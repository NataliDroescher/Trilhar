/**
 * Regras de clima combinadas com a operação (RS, programação feita de um dia para o outro):
 *
 * 1. Termografia e ultrassom não podem ter chuva: chance de chuva acima de 30% no horário
 *    bloqueia a nota; de 1% a 30% ela é despachada com aviso de chance de chuva.
 *    Os demais serviços são despachados mesmo com chuva forte.
 * 2. Alerta de chuva intensa para qualquer nota (não bloqueia, só avisa):
 *    - "Atenção": chuva ≥ 10 mm/h com chance ≥ 60% no horário do serviço;
 *    - "Alerta": chuva ≥ 20 mm/h no horário, ou ≥ 50 mm no dia (nível amarelo do INMET).
 * 3. Nota barrada pelo clima vai para o próximo dia bom da previsão (proximoDiaBom), e a
 *    programação daquele dia segue a prioridade normal das notas.
 */
import type { Parada } from "@/lib/domain/types";
import { normalizeKey } from "@/lib/excel/normalize";
import { minParaHora } from "@/lib/routing/metrics";
import type { ClimaFn } from "@/lib/scheduling/contexto";
import type {
  CondicaoClimatica,
  LimitesClimaticos,
  RequisitosServico,
} from "@/lib/scheduling/modelo";
import { limitesUltrapassados } from "@/lib/scheduling/restricoes/clima";
import { climaDaPrevisao } from "./previsao";
import type { PrevisaoDoDia } from "./tipos";

/** Chance de chuva máxima para termografia e ultrassom (%). */
export const PROB_CHUVA_MAX_SEM_CHUVA = 30;

/** Tipos de serviço que não podem ter chuva (comparação sem acento e sem maiúsculas). */
const TIPOS_SEM_CHUVA = [/termograf/, /ultrass?om/];

export function servicoSemChuva(tipoServico: string): boolean {
  const k = normalizeKey(tipoServico);
  return TIPOS_SEM_CHUVA.some((r) => r.test(k));
}

/**
 * Aplica a regra fixa de termografia/ultrassom aos requisitos do tipo de serviço (mantém o
 * limite cadastrado se ele for mais restritivo).
 */
export function comRegraClimaPadrao(
  tipoServico: string,
  req: RequisitosServico | undefined,
): RequisitosServico | undefined {
  if (!servicoSemChuva(tipoServico)) return req;
  const base: RequisitosServico = req ?? { habilidades: [], materiais: [], equipesNecessarias: 1 };
  const atual = base.clima?.probChuvaMaxPct;
  const clima: LimitesClimaticos = {
    ...(base.clima ?? {}),
    probChuvaMaxPct:
      atual === undefined ? PROB_CHUVA_MAX_SEM_CHUVA : Math.min(atual, PROB_CHUVA_MAX_SEM_CHUVA),
  };
  return { ...base, clima };
}

export interface LimiaresChuvaForte {
  /** "Atenção": mm/h a partir de… */
  atencaoMmH: number;
  /** …com chance de pelo menos (%). */
  atencaoProbPct: number;
  /** "Alerta": mm/h a partir de (qualquer chance). */
  alertaMmH: number;
  /** "Alerta": acumulado no dia (mm) a partir de. */
  alertaMmDia: number;
}

export const LIMIARES_CHUVA_PADRAO: LimiaresChuvaForte = {
  atencaoMmH: 10,
  atencaoProbPct: 60,
  alertaMmH: 20,
  alertaMmDia: 50,
};

export type NivelAvisoClima = "chance_chuva" | "atencao" | "alerta";

export interface AvisoClima {
  visitaId: string;
  equipeId?: string | undefined;
  nivel: NivelAvisoClima;
  mensagem: string;
}

/** Chance de chuva (1%–limite) em serviço que não pode ter chuva: despacha com aviso. */
export function avisoChanceChuva(
  limites: LimitesClimaticos | undefined,
  horas: CondicaoClimatica[],
): string | null {
  if (limites?.probChuvaMaxPct === undefined) return null;
  let pior: CondicaoClimatica | null = null;
  for (const h of horas) if ((h.probChuvaPct ?? 0) > (pior?.probChuvaPct ?? 0)) pior = h;
  if (!pior || !pior.probChuvaPct || pior.probChuvaPct > limites.probChuvaMaxPct) return null;
  return `Chance de chuva de ${pior.probChuvaPct}% às ${minParaHora(pior.inicioMin)}`;
}

/** Alerta de chuva intensa no horário do serviço ou no dia (não bloqueia). */
export function alertaChuvaForte(
  horasServico: CondicaoClimatica[],
  horasDia: CondicaoClimatica[],
  lim: LimiaresChuvaForte = LIMIARES_CHUVA_PADRAO,
): { nivel: "atencao" | "alerta"; mensagem: string } | null {
  const forte = horasServico.find((h) => h.chuvaMmH >= lim.alertaMmH);
  if (forte)
    return {
      nivel: "alerta",
      mensagem: `Alerta de chuva intensa: ${forte.chuvaMmH} mm/h às ${minParaHora(forte.inicioMin)}`,
    };
  const totalDia = horasDia.reduce((s, h) => s + h.chuvaMmH, 0);
  if (totalDia >= lim.alertaMmDia)
    return {
      nivel: "alerta",
      mensagem: `Alerta de chuva intensa: ${Math.round(totalDia)} mm previstos no dia`,
    };
  const atencao = horasServico.find(
    (h) =>
      h.chuvaMmH >= lim.atencaoMmH &&
      // sem probabilidade informada, a chuva prevista conta como certa
      (h.probChuvaPct === undefined || h.probChuvaPct >= lim.atencaoProbPct),
  );
  if (atencao)
    return {
      nivel: "atencao",
      mensagem: `Atenção, chuva forte: ${atencao.chuvaMmH} mm/h${atencao.probChuvaPct !== undefined ? ` (${atencao.probChuvaPct}%)` : ""} às ${minParaHora(atencao.inicioMin)}`,
    };
  return null;
}

/** Avisos de clima de uma visita programada entre `inicioMin` e `fimMin`. */
export function avisosDaVisita(
  visita: Parada,
  inicioMin: number,
  fimMin: number,
  clima: ClimaFn | undefined,
  lim: LimiaresChuvaForte = LIMIARES_CHUVA_PADRAO,
): AvisoClima[] {
  if (!clima) return [];
  const horas = clima(visita, inicioMin, fimMin) ?? [];
  const dia = clima(visita, 0, 1440) ?? horas;
  const r: AvisoClima[] = [];
  const chance = avisoChanceChuva(visita.requisitos?.clima, horas);
  if (chance) r.push({ visitaId: visita.id, nivel: "chance_chuva", mensagem: chance });
  const forte = alertaChuvaForte(horas, dia, lim);
  if (forte) r.push({ visitaId: visita.id, ...forte });
  return r;
}

/**
 * Primeiro dia (entre as previsões dadas, em ordem) em que a visita cabe numa faixa contínua
 * do expediente [inicioMin, fimMin) sem ultrapassar os limites climáticos. null = nenhum dia
 * bom no horizonte da previsão (ou sem previsão para o local).
 */
export function proximoDiaBom(
  visita: Parada,
  previsoes: PrevisaoDoDia[],
  expediente: { inicioMin: number; fimMin: number },
  duracaoMin = visita.tempoMin,
): string | null {
  const limites = visita.requisitos?.clima;
  if (!limites) return null;
  const dur = Math.max(1, duracaoMin);
  for (const prev of [...previsoes].sort((a, b) => a.dia.localeCompare(b.dia))) {
    const clima = climaDaPrevisao(prev);
    if (!clima) continue;
    for (let ini = expediente.inicioMin; ini + dur <= expediente.fimMin; ini += 60) {
      const horas = clima(visita, ini, ini + dur);
      if (horas && horas.every((h) => limitesUltrapassados(limites, h).length === 0))
        return prev.dia;
    }
  }
  return null;
}

export interface Remarcacao {
  visitaId: string;
  /** Próximo dia bom ("AAAA-MM-DD") ou null se a previsão não mostra nenhum. */
  dia: string | null;
  prioridade: number;
}

/**
 * Remarca as notas barradas pelo clima para o próximo dia bom, em ordem de prioridade
 * (P1 primeiro, depois a mais antiga). A programação do dia de destino continua decidindo
 * pela prioridade, então uma nota remarcada não passa na frente de uma mais urgente.
 */
export function remarcarPorClima(
  barradas: Parada[],
  previsoes: PrevisaoDoDia[],
  expediente: { inicioMin: number; fimMin: number },
): Remarcacao[] {
  return [...barradas]
    .sort(
      (a, b) =>
        (a.prioridadeEfetiva ?? a.prioridade) - (b.prioridadeEfetiva ?? b.prioridade) ||
        (a.dataMaisAntiga?.getTime() ?? Infinity) - (b.dataMaisAntiga?.getTime() ?? Infinity),
    )
    .map((v) => ({
      visitaId: v.id,
      dia: proximoDiaBom(v, previsoes, expediente),
      prioridade: v.prioridadeEfetiva ?? v.prioridade,
    }));
}
