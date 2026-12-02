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
import { chavePar, chavePonto, type MatrizViagem, type ProvedorViagemId } from "./tipos";

/** Mesmo limite da server function de matriz (viagem.functions.ts). */
const MAX_PONTOS_MATRIZ = 1500;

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
  /** Provedor que de fato gerou os números (linha_reta quando o pedido falhou). */
  provedor: ProvedorViagemId;
  /** Provedor pedido. Uma falha não faz o app pedir de novo em loop: só uma nova roteirização tenta. */
  pedido?: ProvedorViagemId;
  aviso?: string;
  requisicoes: number;
}

/**
 * Acima disto, o cache de pares do navegador (localStorage) não compensa: 200 pontos já são
 * 40 mil pares; 1.200 pontos seriam 1,4 milhão de chaves na memória da aba (trava o mapa).
 * O servidor mantém o cache completo em disco.
 */
const MAX_PONTOS_CACHE_NAVEGADOR = 200;

/**
 * Linha reta sem montar a matriz: só a lista de pontos. Os pares ausentes caem na estimativa
 * em linha reta de `montarViagem` (haversine × fator, velocidade média), com os mesmos números
 * e sem custo de memória mesmo com milhares de pontos.
 */
export async function matrizLinhaReta(
  pontos: LatLng[],
  _cfg?: Configuracao,
  pedido?: ProvedorViagemId,
): Promise<MatrizDoDia> {
  const unicos = [...new Map(pontos.map((p) => [chavePonto(p), p])).values()];
  const md: MatrizDoDia = {
    matriz: { pontos: unicos, km: [], min: [] },
    provedor: "linha_reta",
    requisicoes: 0,
  };
  if (pedido) md.pedido = pedido;
  return md;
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
  const unicos = [...new Map(pontos.map((p) => [chavePonto(p), p])).values()];
  if (unicos.length > MAX_PONTOS_MATRIZ)
    return {
      ...(await matrizLinhaReta(unicos, cfg, provedor)),
      aviso: `São ${unicos.length} pontos no dia; o cálculo pelas ruas aceita até ${MAX_PONTOS_MATRIZ}. Usando linha reta.`,
    };
  const usarCacheLocal = unicos.length <= MAX_PONTOS_CACHE_NAVEGADOR;
  const cache = usarCacheLocal ? cacheNavegador(provedor) : null;
  if (cache) {
    const completo = unicos.every((a) =>
      unicos.every((b) => a === b || cache.get(chavePar(provedor, a, b))),
    );
    if (completo) {
      const r = await calcularMatriz(
        unicos,
        {
          id: provedor,
          nome: provedor,
          blocoMaximo: 1,
          calcular: async () => ({ km: [], min: [] }),
        },
        cache,
      );
      return { matriz: r.matriz, provedor, pedido: provedor, requisicoes: 0 };
    }
  }
  try {
    // Uma nova tentativa: a conexão com o servidor local cai quando a rede muda (ERR_NETWORK_CHANGED).
    const r = await buscarNoServidor({ provedor, pontos: unicos }).catch(async () => {
      await new Promise((ok) => setTimeout(ok, 1500));
      return buscarNoServidor({ provedor, pontos: unicos });
    });
    if (cache) {
      r.matriz.pontos.forEach((a, i) =>
        r.matriz.pontos.forEach((b, j) => {
          if (i !== j && r.matriz.km[i]?.[j] != null)
            cache.set(chavePar(provedor, a, b), [r.matriz.km[i]![j]!, r.matriz.min[i]![j] ?? null]);
        }),
      );
      cache.salvar();
    }
    const resultado: MatrizDoDia = {
      matriz: r.matriz,
      provedor,
      pedido: provedor,
      requisicoes: r.requisicoes,
    };
    if (r.aviso) resultado.aviso = r.aviso;
    return resultado;
  } catch (e) {
    return {
      ...(await matrizLinhaReta(unicos, cfg, provedor)),
      aviso: `Não foi possível usar ${provedor.toUpperCase()}: ${e instanceof Error ? e.message : String(e)}. Usando linha reta.`,
    };
  }
}

/**
 * A matriz já carregada serve para estes pontos? Vale também a linha reta de reserva de um
 * pedido que falhou (não pede de novo em loop; a próxima roteirização tenta outra vez).
 */
export function matrizCobre(
  md: MatrizDoDia | null | undefined,
  provedor: ProvedorViagemId,
  pontos: LatLng[],
): md is MatrizDoDia {
  if (!md || (md.pedido ?? md.provedor) !== provedor) return false;
  const tem = new Set(md.matriz.pontos.map(chavePonto));
  return pontos.every((p) => tem.has(chavePonto(p)));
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
