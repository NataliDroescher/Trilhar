import {
  raioEfetivoKm,
  type Configuracao,
  type Equipe,
  type LatLng,
  type Parada,
} from "@/lib/domain/types";
import type { DistanciaFn } from "@/lib/routing/distance";
import { horaParaMin } from "@/lib/routing/metrics";
import type { CondicaoClimatica, Intervalo, ViagemFn } from "./modelo";

/** Equipe com os parâmetros já resolvidos (padrões aplicados) para o motor. */
export interface Recurso {
  equipe: Equipe;
  id: string;
  inicioMin: number;
  jornadaMin: number;
  horaExtraMaxMin: number;
  almoco?: Intervalo | undefined;
  habilidades: Record<string, number>;
  /** undefined = estoque não controlado. */
  estoque?: Record<string, number> | undefined;
  raioMaxKm?: number | undefined;
  /** Minutos da jornada reservados para urgências (o planejamento não pode ocupar). */
  reservaMin: number;
}

/** Previsão do tempo para um local entre dois horários (null = sem previsão). */
export type ClimaFn = (
  local: LatLng,
  inicioMin: number,
  fimMin: number,
) => CondicaoClimatica[] | null;

export interface Contexto {
  cfg: Configuracao;
  /** Distância em km (linha reta × fator ou matriz). Usada no raio e nas regras legadas. */
  dist: DistanciaFn;
  viagem: ViagemFn;
  clima?: ClimaFn | undefined;
  /** Minutos extras de deslocamento até a visita (folga para SLA apertado). */
  folgaViagem?: ((v: Parada) => number) | undefined;
  /** Instante "agora" (para SLA). */
  agora: Date;
  /** 00:00 do dia programado (SLA dinâmico, clima). */
  dataPlano: Date;
  /** Equipe de cada visita no plano já combinado (estabilidade ao reotimizar). */
  planoAnterior?: ReadonlyMap<string, string> | undefined;
  /**
   * Região (convexa) de cada visita: a única equipe que pode atendê-la, para que rotas de
   * equipes diferentes não se cruzem (ver regioes.ts). Ausente = qualquer equipe.
   */
  regiao?: ReadonlyMap<string, string> | undefined;
}

/** Viagem a velocidade constante a partir de uma função de distância (comportamento atual). */
export function viagemPorVelocidade(dist: DistanciaFn, velocidadeKmh: number): ViagemFn {
  const vel = velocidadeKmh > 0 ? velocidadeKmh : 30;
  return (a, b) => {
    const km = dist(a, b);
    return { km, min: (km / vel) * 60 };
  };
}

export function criarContexto(
  cfg: Configuracao,
  dist: DistanciaFn,
  extra: {
    viagem?: ViagemFn | undefined;
    clima?: ClimaFn | undefined;
    folgaViagem?: ((v: Parada) => number) | undefined;
    agora?: Date | undefined;
    dataPlano?: Date | undefined;
    planoAnterior?: ReadonlyMap<string, string> | undefined;
    regiao?: ReadonlyMap<string, string> | undefined;
  } = {},
): Contexto {
  return {
    cfg,
    dist,
    viagem: extra.viagem ?? viagemPorVelocidade(dist, cfg.velocidadeKmh),
    clima: extra.clima,
    folgaViagem: extra.folgaViagem,
    agora: extra.agora ?? new Date(),
    dataPlano: extra.dataPlano ?? new Date(new Date().setHours(0, 0, 0, 0)),
    planoAnterior: extra.planoAnterior,
    regiao: extra.regiao,
  };
}

export function criarRecurso(equipe: Equipe, cfg: Configuracao): Recurso {
  return {
    equipe,
    id: equipe.id,
    inicioMin: horaParaMin(equipe.inicioJornada ?? cfg.horaInicio),
    jornadaMin: equipe.jornadaHoras * 60,
    horaExtraMaxMin: Math.max(0, equipe.horaExtraMaxMin ?? 0),
    almoco: equipe.almoco,
    habilidades: equipe.habilidades ?? {},
    estoque: equipe.estoque,
    raioMaxKm: raioEfetivoKm(equipe, cfg),
    reservaMin:
      (equipe.jornadaHoras * 60 * Math.min(50, Math.max(0, cfg.reservaUrgenciaPct ?? 0))) / 100,
  };
}

/** Multiplicador da duração do serviço conforme a proficiência da equipe nas habilidades exigidas. */
export function multiplicadorDuracao(visita: Parada, recurso: Recurso, cfg: Configuracao): number {
  const tabela = cfg.multiplicadorNivel;
  const exigidas = visita.requisitos?.habilidades ?? [];
  if (!tabela || !exigidas.length) return 1;
  let soma = 0;
  for (const h of exigidas) {
    const nivel = recurso.habilidades[h.codigo] ?? h.nivel;
    soma += tabela[nivel] ?? 1;
  }
  return soma / exigidas.length;
}
