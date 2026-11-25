/**
 * Lado do navegador: obtém a matriz do dia (cache local → servidor → linha reta) e monta
 * as funções síncronas que o motor usa, já com os ajustes do planejador.
 */
import type { Configuracao, LatLng } from "@/lib/domain/types";
import { haversineKm } from "@/lib/routing/distance";
import { viagemPorVelocidade } from "@/lib/scheduling/contexto";
import type { ViagemFn } from "@/lib/scheduling/modelo";
import { aplicarAjustes, type AjustesViagem } from "./ajustes";
import { consultarMatriz } from "./consulta";
import { calcularMatriz, type CachePares } from "./matriz";
import { provedorLinhaRetaMatriz } from "./provedores";
import { chavePar, chavePonto, type MatrizViagem, type ProvedorViagemId } from "./tipos";

const PREFIXO = "roteirizador-notas:viagem:";
const LIMITE_BYTES = 4_000_000;

/** Cache de pares no localStorage (por provedor). Falhas de armazenamento são ignoradas. */
function cacheNavegador(provedor: ProvedorViagemId): CachePares & { salvar: () => void } {
  let dados: Record<string, [number | null, number | null]> = {};
  try {
    dados = JSON.parse(localStorage.getItem(PREFIXO + provedor) ?? "{}");
  } catch {
    dados = {};
  }
  let sujo = false;
  return {
    get: (k) => dados[k],
    set: (k, v) => {
      dados[k] = v;
      sujo = true;
    },
    salvar: () => {
      if (!sujo) return;
      try {
        const s = JSON.stringify(dados);
        if (s.length < LIMITE_BYTES) localStorage.setItem(PREFIXO + provedor, s);
      } catch {
        /* armazenamento cheio ou bloqueado */
      }
    },
  };
}

export function limparCacheNavegador(): void {
  try {
    for (const k of Object.keys(localStorage))
      if (k.startsWith(PREFIXO)) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

export interface MatrizDoDia {
  matriz: MatrizViagem;
  provedor: ProvedorViagemId;
  aviso?: string;
  requisicoes: number;
}

/** Matriz em linha reta (sem rede). */
export async function matrizLinhaReta(pontos: LatLng[], cfg: Configuracao): Promise<MatrizDoDia> {
  const r = await calcularMatriz(
    pontos,
    provedorLinhaRetaMatriz(cfg.fatorCorrecao, cfg.velocidadeKmh),
    { get: () => undefined, set: () => {} },
  );
  return { matriz: r.matriz, provedor: "linha_reta", requisicoes: 0 };
}

/**
 * Obtém a matriz entre os pontos com o provedor pedido. Usa primeiro o cache do navegador;
 * só chama o servidor se faltar algum par. Em caso de falha, cai para linha reta com aviso.
 */
export async function obterMatriz(
  pontos: LatLng[],
  provedor: ProvedorViagemId,
  cfg: Configuracao,
  buscarNoServidor: (p: {
    provedor: "ors" | "osrm";
    pontos: LatLng[];
  }) => Promise<{ matriz: MatrizViagem; requisicoes: number; aviso?: string }>,
): Promise<MatrizDoDia> {
  if (provedor === "linha_reta") return matrizLinhaReta(pontos, cfg);
  const cache = cacheNavegador(provedor);
  const unicos = [...new Map(pontos.map((p) => [chavePonto(p), p])).values()];
  const completo = unicos.every((a) =>
    unicos.every((b) => a === b || cache.get(chavePar(provedor, a, b))),
  );
  if (completo) {
    const r = await calcularMatriz(
      unicos,
      { id: provedor, nome: provedor, blocoMaximo: 1, calcular: async () => ({ km: [], min: [] }) },
      cache,
    );
    return { matriz: r.matriz, provedor, requisicoes: 0 };
  }
  try {
    const r = await buscarNoServidor({ provedor, pontos: unicos });
    r.matriz.pontos.forEach((a, i) =>
      r.matriz.pontos.forEach((b, j) => {
        if (i !== j && r.matriz.km[i]?.[j] != null)
          cache.set(chavePar(provedor, a, b), [r.matriz.km[i]![j]!, r.matriz.min[i]![j] ?? null]);
      }),
    );
    cache.salvar();
    const resultado: MatrizDoDia = { matriz: r.matriz, provedor, requisicoes: r.requisicoes };
    if (r.aviso) resultado.aviso = r.aviso;
    return resultado;
  } catch (e) {
    const linha = await matrizLinhaReta(pontos, cfg);
    return {
      ...linha,
      aviso: `Não foi possível usar ${provedor.toUpperCase()}: ${e instanceof Error ? e.message : String(e)}. Usando linha reta.`,
    };
  }
}

export interface ViagemDoDia {
  viagem: ViagemFn;
  /** Distância em km (para raio, regras legadas e métricas). */
  dist: (a: LatLng, b: LatLng) => number;
}

/** Junta matriz + estimativa de reserva + ajustes do planejador numa função de viagem para o motor. */
export function montarViagem(
  matriz: MatrizViagem | null,
  cfg: Configuracao,
  ajustes: AjustesViagem,
  dataPlano: Date,
): ViagemDoDia {
  const fator = cfg.fatorCorrecao > 0 ? cfg.fatorCorrecao : 1;
  const distReta = (a: LatLng, b: LatLng) => haversineKm(a, b) * fator;
  const reserva = viagemPorVelocidade(distReta, cfg.velocidadeKmh);
  const consulta = matriz ? consultarMatriz(matriz, reserva) : { viagem: reserva, dist: distReta };
  return { viagem: aplicarAjustes(consulta.viagem, ajustes, dataPlano), dist: consulta.dist };
}

/** "AAAA-MM-DD" → Date local à meia-noite. */
export function dataLocal(iso: string): Date {
  const [a, m, d] = iso.split("-").map(Number);
  return a && m && d ? new Date(a, m - 1, d) : new Date(new Date().setHours(0, 0, 0, 0));
}
