/**
 * Transporte compacto da matriz entre servidor e navegador.
 *
 * Uma matriz de 1.200 pontos tem 1,44 milhão de pares × (km, min). Como arrays de números,
 * a resposta da server function passa do limite de serialização (32 MB) e quebra a
 * roteirização. Aqui cada matriz vira um Float32Array em base64 (null → NaN): ~4 bytes por
 * valor, precisão de sobra para km e minutos.
 */
import type { LatLng } from "@/lib/domain/types";
import type { MatrizViagem } from "./tipos";

export interface MatrizCompacta {
  pontos: LatLng[];
  /** km[i][j] em Float32 (linha a linha), base64. NaN = sem valor. */
  km: string;
  min: string;
}

function paraBase64(bytes: Uint8Array): string {
  const B = (globalThis as { Buffer?: { from(b: Uint8Array): { toString(enc: string): string } } })
    .Buffer;
  if (B) return B.from(bytes).toString("base64");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function deBase64(texto: string): Uint8Array {
  const bin = atob(texto);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function codificar(linhas: (number | null)[][], n: number): string {
  const f = new Float32Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const v = linhas[i]?.[j];
      f[i * n + j] = v === null || v === undefined ? NaN : v;
    }
  return paraBase64(new Uint8Array(f.buffer));
}

function decodificar(texto: string, n: number): (number | null)[][] {
  const bytes = deBase64(texto);
  const f = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4));
  if (f.length !== n * n) throw new Error("Matriz de viagem corrompida no transporte");
  const linhas: (number | null)[][] = [];
  for (let i = 0; i < n; i++) {
    const l: (number | null)[] = new Array(n);
    for (let j = 0; j < n; j++) {
      const v = f[i * n + j]!;
      l[j] = Number.isNaN(v) ? null : v;
    }
    linhas.push(l);
  }
  return linhas;
}

export function compactarMatriz(m: MatrizViagem): MatrizCompacta {
  const n = m.pontos.length;
  return { pontos: m.pontos, km: codificar(m.km, n), min: codificar(m.min, n) };
}

export function expandirMatriz(c: MatrizCompacta): MatrizViagem {
  const n = c.pontos.length;
  return { pontos: c.pontos, km: decodificar(c.km, n), min: decodificar(c.min, n) };
}
