/**
 * Modelo do motor de programação (Technician Routing and Scheduling Problem).
 *
 * Unidades:
 * - tempo em minutos desde 00:00 do dia programado (o planejamento multi-dia usará
 *   minutos desde 00:00 do primeiro dia do horizonte, sem mudar estes tipos);
 * - distância em km.
 */
import type { LatLng } from "@/lib/domain/types";

/** Habilidade exigida (ou possuída) com nível de proficiência 1..5. */
export interface NivelHabilidade {
  codigo: string;
  nivel: number;
}

export interface MaterialQtd {
  codigo: string;
  quantidade: number;
}

/** Limites climáticos de um serviço. Campo ausente = sem limite. */
export interface LimitesClimaticos {
  chuvaMmHMax?: number;
  ventoKmhMax?: number;
  rajadaKmhMax?: number;
  /** true = não executar com raio/tempestade prevista. */
  semTempestade?: boolean;
  tempMinC?: number;
  tempMaxC?: number;
  /**
   * Probabilidade de chuva máxima (%) no horário do serviço. Acima disso a nota não é despachada;
   * entre 1% e o limite ela é despachada com aviso de chance de chuva (ex.: termografia e
   * ultrassom, 30%).
   */
  probChuvaMaxPct?: number;
}

/** Requisitos de um tipo de serviço (ou de uma nota específica). */
export interface RequisitosServico {
  habilidades: NivelHabilidade[];
  materiais: MaterialQtd[];
  clima?: LimitesClimaticos;
  /** Equipes que precisam estar juntas no local (sincronismo). Padrão 1. */
  equipesNecessarias: number;
}

export const REQUISITOS_VAZIOS: RequisitosServico = {
  habilidades: [],
  materiais: [],
  equipesNecessarias: 1,
};

/**
 * Janela de tempo. Por padrão limita o INÍCIO do serviço;
 * com `ateConclusao` o serviço também precisa terminar até `fimMin` (ex.: horário de acesso ao local).
 */
export interface JanelaTempo {
  inicioMin: number;
  fimMin: number;
  ateConclusao?: boolean;
}

export interface Intervalo {
  /** Mais cedo que o intervalo pode começar. */
  inicioMin: number;
  /** Mais tarde que o intervalo pode terminar. */
  fimMin: number;
  duracaoMin: number;
}

/** Condição climática prevista para uma hora e um local. */
export interface CondicaoClimatica {
  inicioMin: number;
  chuvaMmH: number;
  ventoKmh: number;
  rajadaKmh: number;
  tempestade: boolean;
  tempC: number;
  /** Probabilidade de chuva na hora (%). Ausente = o provedor não informou. */
  probChuvaPct?: number | undefined;
}

/** Tempo e distância de um deslocamento. */
export interface Viagem {
  km: number;
  min: number;
  /** Destino inacessível no horário (bloqueio cadastrado pelo planejador). */
  bloqueio?: string | undefined;
  /** Explicação dos ajustes aplicados (pico, lentidão, desvio, zona de risco). */
  ajustes?: string[] | undefined;
}

/**
 * Função de viagem usada pelo motor. Recebe o horário de partida para permitir
 * multiplicadores de pico, bloqueios e zonas de risco (Fase 3).
 */
export type ViagemFn = (a: LatLng, b: LatLng, partidaMin: number) => Viagem;

/** Códigos das restrições duras. */
export type CodigoRestricao =
  | "HABILIDADE"
  | "JANELA"
  | "JORNADA"
  | "INTERVALO"
  | "MATERIAL"
  | "CLIMA"
  | "DEPENDENCIA"
  | "RAIO"
  | "KM"
  | "SERVICOS"
  | "SINCRONISMO"
  | "ACESSO"
  | "REGIAO"
  | "TERRITORIO"
  | "SEM_EQUIPE";

export interface Violacao {
  codigo: CodigoRestricao;
  /** Visita envolvida, quando a violação é de uma visita específica. */
  visitaId?: string | undefined;
  mensagem: string;
}

/** Códigos dos objetivos suaves. */
export type CodigoObjetivo =
  | "naoAtendidas"
  | "prioridade"
  | "deslocamento"
  | "horaExtra"
  | "equilibrio"
  | "preferenciaHorario"
  | "superqualificacao"
  | "estabilidade";
