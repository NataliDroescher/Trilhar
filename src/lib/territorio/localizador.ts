/**
 * Localiza cidade e bairro de uma coordenada por ponto-em-polígono sobre malhas GeoJSON
 * (municípios do IBGE; bairros do IBGE/Censo 2022 ou outra malha). Puro, sem rede.
 */
import type { LatLng, Localidade } from "@/lib/domain/types";

type Anel = [number, number][];
export type GeometriaGeo =
  | { type: "Polygon"; coordinates: Anel[] }
  | { type: "MultiPolygon"; coordinates: Anel[][] }
  | { type: string; coordinates?: unknown };

export interface FeicaoGeo {
  type?: string;
  properties?: Record<string, unknown> | null;
  geometry: GeometriaGeo | null;
}

export interface ColecaoGeo {
  type?: string;
  features: FeicaoGeo[];
}

interface Item {
  local: Localidade;
  /** Polígonos: cada um é [anel externo, ...buracos]. */
  poligonos: Anel[][];
  caixa: [number, number, number, number]; // minLng, minLat, maxLng, maxLat
}

function dentroAnel(x: number, y: number, anel: Anel): boolean {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i]!;
    const [xj, yj] = anel[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

function dentroPoligono(x: number, y: number, pol: Anel[]): boolean {
  if (!pol.length || !dentroAnel(x, y, pol[0]!)) return false;
  for (let k = 1; k < pol.length; k++) if (dentroAnel(x, y, pol[k]!)) return false;
  return true;
}

function poligonosDe(g: GeometriaGeo | null): Anel[][] {
  if (!g) return [];
  if (g.type === "Polygon") return [(g as { coordinates: Anel[] }).coordinates];
  if (g.type === "MultiPolygon") return (g as { coordinates: Anel[][] }).coordinates;
  return [];
}

export interface Localizador {
  localizar(p: LatLng): Localidade | null;
  tamanho: number;
}

/**
 * Monta o localizador a partir de uma coleção GeoJSON. `identificar` lê o código e o nome de
 * cada feição (feições sem identificação são ignoradas).
 */
export function criarLocalizador(
  colecao: ColecaoGeo,
  identificar: (props: Record<string, unknown>) => Localidade | null,
): Localizador {
  const itens: Item[] = [];
  for (const f of colecao.features ?? []) {
    const local = identificar(f.properties ?? {});
    const poligonos = poligonosDe(f.geometry);
    if (!local || !poligonos.length) continue;
    const caixa: Item["caixa"] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const pol of poligonos)
      for (const [x, y] of pol[0] ?? []) {
        caixa[0] = Math.min(caixa[0], x);
        caixa[1] = Math.min(caixa[1], y);
        caixa[2] = Math.max(caixa[2], x);
        caixa[3] = Math.max(caixa[3], y);
      }
    itens.push({ local, poligonos, caixa });
  }
  return {
    tamanho: itens.length,
    localizar(p) {
      const x = p.lng;
      const y = p.lat;
      for (const it of itens) {
        const c = it.caixa;
        if (x < c[0] || x > c[2] || y < c[1] || y > c[3]) continue;
        if (it.poligonos.some((pol) => dentroPoligono(x, y, pol))) return it.local;
      }
      return null;
    },
  };
}

const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Primeiro campo preenchido entre os nomes dados (sem diferenciar maiúsculas). */
export function campo(props: Record<string, unknown>, nomes: string[]): string {
  const porChave = new Map(Object.keys(props).map((k) => [k.toLowerCase(), k]));
  for (const n of nomes) {
    const k = porChave.get(n.toLowerCase());
    if (k && texto(props[k])) return texto(props[k]);
  }
  return "";
}

/**
 * Identificação de bairro nas malhas mais comuns: IBGE Censo 2022 (CD_BAIRRO, NM_BAIRRO),
 * OpenStreetMap (name) e arquivos de prefeituras (bairro, nome).
 */
export function identificarBairro(props: Record<string, unknown>): Localidade | null {
  const nome = campo(props, ["NM_BAIRRO", "nome_bairro", "bairro", "name", "nome", "NOME"]);
  if (!nome) return null;
  const codigo = campo(props, ["CD_BAIRRO", "cod_bairro", "codigo", "id"]);
  return { codigo, nome };
}

/** Cidade/bairro conhecidos de cada equipamento (id do equipamento → localidades). */
export type Localizacoes = Record<
  string,
  /** bairro ausente = ainda não consultado; null = consultado, sem bairro. */
  { cidade: Localidade | null; bairro?: Localidade | null | undefined }
>;

/** Põe cidade e bairro nas visitas (pelo equipamento). Sem localização, a visita fica como está. */
export function aplicarLocalizacao<
  T extends {
    id: string;
    idEquipamento?: string | undefined;
    cidade?: Localidade | undefined;
    bairro?: Localidade | undefined;
  },
>(paradas: T[], loc: Localizacoes): T[] {
  if (!Object.keys(loc).length) return paradas;
  return paradas.map((p) => {
    const l = loc[p.idEquipamento ?? p.id];
    if (!l?.cidade) return p;
    return { ...p, cidade: l.cidade, ...(l.bairro ? { bairro: l.bairro } : {}) };
  });
}
