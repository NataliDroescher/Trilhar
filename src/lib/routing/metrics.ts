import type { Configuracao, Equipe, LatLng, Parada } from "@/lib/domain/types";
import type { DistanciaFn } from "./distance";

export interface Trecho {
  idEquipamento: string;
  distanciaKm: number;
  deslocamentoMin: number;
  chegadaMin: number; // minutos desde 00:00
  saidaMin: number;
  /** Início do serviço, quando há espera (janela/dependência). */
  inicioServicoMin?: number | undefined;
  /** Ajustes aplicados ao deslocamento (pico, lentidão, desvio, zona de risco, folga de SLA). */
  ajustes?: string[] | undefined;
}

export interface MetricasRota {
  paradas: number;
  servicos: number;
  kmTotal: number;
  retornoKm: number;
  deslocamentoMin: number;
  servicoMin: number;
  /** Tempo de montar a cena (uma vez por parada). Faz parte do tempo total. */
  preparoMin: number;
  tempoTotalMin: number;
  inicioMin: number;
  fimMin: number;
  trechos: Trecho[];
  violacoes: { servicos: boolean; km: boolean; jornada: boolean };
  /** Demais restrições violadas (janela, acesso, clima, almoço…), em texto. */
  alertas?: string[] | undefined;
  horaExtraMin?: number | undefined;
}

export function horaParaMin(hora: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hora.trim());
  if (!m) return 8 * 60;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minParaHora(min: number): string {
  const total = Math.round(min);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Minutos para montar a cena em cada visita (cfg.tempoPreparoMin; 0 se ausente ou inválido). */
export function preparoPorVisita(cfg: Pick<Configuracao, "tempoPreparoMin">): number {
  const t = cfg.tempoPreparoMin;
  return typeof t === "number" && Number.isFinite(t) && t > 0 ? t : 0;
}

export function contarServicos(paradas: Parada[]): number {
  return paradas.reduce((s, p) => s + p.notas.length, 0);
}

export function calcularMetricas(
  equipe: Pick<Equipe, "base" | "maxServicos" | "kmMax" | "jornadaHoras">,
  paradas: Parada[],
  cfg: Configuracao,
  dist: DistanciaFn,
): MetricasRota {
  const inicioMin = horaParaMin(cfg.horaInicio);
  const vel = cfg.velocidadeKmh > 0 ? cfg.velocidadeKmh : 30;
  let atual: LatLng = equipe.base;
  let relogio = inicioMin;
  let km = 0;
  let deslocamento = 0;
  let servico = 0;
  let preparo = 0;
  const preparoVisita = preparoPorVisita(cfg);
  const trechos: Trecho[] = [];
  for (const p of paradas) {
    const d = dist(atual, p);
    const t = (d / vel) * 60;
    km += d;
    deslocamento += t;
    relogio += t;
    const chegada = relogio;
    relogio += preparoVisita + p.tempoMin;
    servico += p.tempoMin;
    preparo += preparoVisita;
    trechos.push({
      idEquipamento: p.id,
      distanciaKm: d,
      deslocamentoMin: t,
      chegadaMin: chegada,
      saidaMin: relogio,
    });
    atual = p;
  }
  let retornoKm = 0;
  if (cfg.retornarBase && paradas.length) {
    retornoKm = dist(atual, equipe.base);
    const t = (retornoKm / vel) * 60;
    km += retornoKm;
    deslocamento += t;
    relogio += t;
  }
  const servicos = contarServicos(paradas);
  const tempoTotal = deslocamento + servico + preparo;
  return {
    paradas: paradas.length,
    servicos,
    kmTotal: km,
    retornoKm,
    deslocamentoMin: deslocamento,
    servicoMin: servico,
    preparoMin: preparo,
    tempoTotalMin: tempoTotal,
    inicioMin,
    fimMin: relogio,
    trechos,
    violacoes: {
      servicos: servicos > equipe.maxServicos,
      km: km > equipe.kmMax + 1e-9,
      jornada: tempoTotal > equipe.jornadaHoras * 60 + 1e-9,
    },
  };
}

export function temViolacao(m: MetricasRota): boolean {
  return m.violacoes.servicos || m.violacoes.km || m.violacoes.jornada;
}
