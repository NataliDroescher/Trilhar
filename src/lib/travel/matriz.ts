import type { LatLng } from "@/lib/domain/types";
import type { LimitadorCota } from "./limitador";
import {
  chavePar,
  chavePonto,
  particionar,
  type MatrizViagem,
  type TravelTimeProvider,
} from "./tipos";

/** Cache de pares [km, min]. O tempo-base não depende do horário (sem trânsito), então a chave é só o par. */
export interface CachePares {
  get(chave: string): [number | null, number | null] | undefined;
  set(chave: string, valor: [number | null, number | null]): void;
}

export function cacheEmMemoria(): CachePares & { tamanho: () => number } {
  const m = new Map<string, [number | null, number | null]>();
  return { get: (k) => m.get(k), set: (k, v) => void m.set(k, v), tamanho: () => m.size };
}

export interface ResultadoMatriz {
  matriz: MatrizViagem;
  requisicoes: number;
  paresDoCache: number;
  paresNovos: number;
}

/**
 * Monta a matriz completa entre os pontos, buscando no provedor apenas os pares que faltam
 * no cache e dividindo em blocos que respeitam o tamanho máximo por requisição.
 */
export async function calcularMatriz(
  pontosEntrada: LatLng[],
  provedor: TravelTimeProvider,
  cache: CachePares,
  limitador?: LimitadorCota,
): Promise<ResultadoMatriz> {
  const unicos = new Map<string, LatLng>();
  for (const p of pontosEntrada) unicos.set(chavePonto(p), p);
  const pontos = [...unicos.values()];
  const n = pontos.length;
  const km: (number | null)[][] = pontos.map(() => Array<number | null>(n).fill(null));
  const min: (number | null)[][] = pontos.map(() => Array<number | null>(n).fill(null));
  const faltando = new Set<string>();
  const linhas = new Set<number>();
  const colunas = new Set<number>();
  let paresDoCache = 0;

  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) {
        km[i]![j] = 0;
        min[i]![j] = 0;
        continue;
      }
      const c = cache.get(chavePar(provedor.id, pontos[i]!, pontos[j]!));
      if (c) {
        km[i]![j] = c[0];
        min[i]![j] = c[1];
        paresDoCache++;
      } else {
        faltando.add(`${i},${j}`);
        linhas.add(i);
        colunas.add(j);
      }
    }

  let requisicoes = 0;
  let paresNovos = 0;
  if (faltando.size) {
    const origens = [...linhas];
    const destinos = [...colunas];
    for (const bo of particionar(origens.length, provedor.blocoMaximo).map((b) =>
      b.map((k) => origens[k]!),
    ))
      for (const bd of particionar(destinos.length, provedor.blocoMaximo).map((b) =>
        b.map((k) => destinos[k]!),
      )) {
        if (!bo.some((i) => bd.some((j) => faltando.has(`${i},${j}`)))) continue;
        await limitador?.consumir();
        const r = await provedor.calcular(
          bo.map((i) => pontos[i]!),
          bd.map((j) => pontos[j]!),
        );
        requisicoes++;
        bo.forEach((i, a) =>
          bd.forEach((j, b) => {
            // Só preenche o que faltava: pares do cache não são sobrescritos pela resposta do bloco.
            if (i === j || !faltando.delete(`${i},${j}`)) return;
            const vKm = r.km[a]?.[b] ?? null;
            const vMin = r.min[a]?.[b] ?? null;
            km[i]![j] = vKm;
            min[i]![j] = vMin;
            paresNovos++;
            if (vKm !== null && vMin !== null)
              cache.set(chavePar(provedor.id, pontos[i]!, pontos[j]!), [vKm, vMin]);
          }),
        );
      }
  }
  return { matriz: { pontos, km, min }, requisicoes, paresDoCache, paresNovos };
}
