import type { LatLng } from "@/lib/domain/types";
import { haversineKm } from "@/lib/routing/distance";
import type { LimitadorCota } from "./limitador";
import { chavePonto, particionar, type MatrizViagem, type TravelTimeProvider } from "./tipos";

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
  /** Erro que interrompeu a consulta (só com `parcialNoErro`). */
  erro?: unknown;
}

export interface OpcoesMatriz {
  /**
   * Só consulta o provedor para pares até esta distância em linha reta (km). Pares mais
   * distantes ficam null e usam a estimativa em linha reta: nenhuma equipe faz esses trajetos
   * no dia, e pedir todos com todos num estado inteiro esgotaria a cota gratuita.
   */
  raioMaxKm?: number | undefined;
  /**
   * Se o provedor falhar no meio (cota, rede, erro do serviço), devolve o que já tem — cache +
   * blocos que chegaram — com o erro em `erro`, em vez de lançar e perder o trabalho.
   */
  parcialNoErro?: boolean;
}

/**
 * Ordem espacial (curva Z sobre uma grade de ~0,1°): pontos vizinhos ficam próximos na lista,
 * então os blocos origem × destino ficam compactos e os blocos distantes são pulados.
 */
function ordemEspacial(pontos: LatLng[], indices: number[]): number[] {
  const chave = (i: number) => {
    const x = Math.max(0, Math.min(65535, Math.round((pontos[i]!.lng + 180) * 10)));
    const y = Math.max(0, Math.min(65535, Math.round((pontos[i]!.lat + 90) * 10)));
    let z = 0;
    for (let b = 15; b >= 0; b--) z = z * 4 + ((y >> b) & 1) * 2 + ((x >> b) & 1);
    return z;
  };
  const z = new Map(indices.map((i) => [i, chave(i)]));
  return [...indices].sort((a, b) => z.get(a)! - z.get(b)! || a - b);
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
  opcoes: OpcoesMatriz = {},
): Promise<ResultadoMatriz> {
  const raio = opcoes.raioMaxKm && opcoes.raioMaxKm > 0 ? opcoes.raioMaxKm : Infinity;
  const unicos = new Map<string, LatLng>();
  for (const p of pontosEntrada) unicos.set(chavePonto(p), p);
  const pontos = [...unicos.values()];
  const n = pontos.length;
  // Chaves montadas uma vez por ponto (não por par): com 1.200 pontos são 1,4 milhão de pares.
  const prefixo = pontos.map((p) => `${provedor.id}|${chavePonto(p)}|`);
  const sufixo = pontos.map(chavePonto);
  const chave = (i: number, j: number) => prefixo[i]! + sufixo[j]!;
  const km: (number | null)[][] = pontos.map(() => Array<number | null>(n).fill(null));
  const min: (number | null)[][] = pontos.map(() => Array<number | null>(n).fill(null));
  const faltando = new Set<number>(); // i * n + j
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
      // Fora do raio: nem consulta o cache; fica para a estimativa em linha reta.
      if (raio !== Infinity && haversineKm(pontos[i]!, pontos[j]!) > raio) continue;
      const c = cache.get(chave(i, j));
      if (c) {
        km[i]![j] = c[0];
        min[i]![j] = c[1];
        paresDoCache++;
      } else {
        faltando.add(i * n + j);
        linhas.add(i);
        colunas.add(j);
      }
    }

  let requisicoes = 0;
  let paresNovos = 0;
  let erro: unknown;
  if (faltando.size) {
    const origens = ordemEspacial(pontos, [...linhas]);
    const destinos = ordemEspacial(pontos, [...colunas]);
    const blocosO = particionar(origens.length, provedor.blocoMaximo).map((b) =>
      b.map((k) => origens[k]!),
    );
    const blocosD = particionar(destinos.length, provedor.blocoMaximo).map((b) =>
      b.map((k) => destinos[k]!),
    );
    try {
      for (const bo of blocosO)
        for (const bd of blocosD) {
          if (!bo.some((i) => bd.some((j) => faltando.has(i * n + j)))) continue;
          await limitador?.consumir();
          const r = await provedor.calcular(
            bo.map((i) => pontos[i]!),
            bd.map((j) => pontos[j]!),
          );
          requisicoes++;
          bo.forEach((i, a) =>
            bd.forEach((j, b) => {
              // Só preenche o que faltava: pares do cache não são sobrescritos pela resposta do bloco.
              if (i === j || !faltando.delete(i * n + j)) return;
              const vKm = r.km[a]?.[b] ?? null;
              const vMin = r.min[a]?.[b] ?? null;
              km[i]![j] = vKm;
              min[i]![j] = vMin;
              paresNovos++;
              if (vKm !== null && vMin !== null) cache.set(chave(i, j), [vKm, vMin]);
            }),
          );
        }
    } catch (e) {
      if (!opcoes.parcialNoErro) throw e;
      erro = e;
    }
  }
  const r: ResultadoMatriz = { matriz: { pontos, km, min }, requisicoes, paresDoCache, paresNovos };
  if (erro !== undefined) r.erro = erro;
  return r;
}
