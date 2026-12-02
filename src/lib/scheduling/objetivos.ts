/**
 * Objetivos suaves. Cada objetivo produz um custo em sua unidade natural; o perfil
 * combina os custos por soma ponderada ou em ordem lexicográfica.
 *
 * | objetivo            | unidade                                                       |
 * |---------------------|---------------------------------------------------------------|
 * | naoAtendidas        | pontos de valor das notas não programadas (prioridade 1 = 270)|
 * | prioridade          | horas desde o início da jornada × urgência da nota            |
 * | deslocamento        | km                                                            |
 * | horaExtra           | horas além da jornada                                         |
 * | equilibrio          | horas de desvio do trabalho de cada equipe em relação à média |
 * | preferenciaHorario  | horas fora do horário preferido pelo cliente                  |
 * | superqualificacao   | níveis de habilidade acima do exigido, por nota               |
 */
import type { Parada } from "@/lib/domain/types";
import type { CodigoObjetivo } from "./modelo";
import type { RotaSimulada } from "./simulacao";
import { PRIORIDADE_MINIMA, prioridadeDe } from "./sla";

export type Custos = Record<CodigoObjetivo, number>;

export const OBJETIVOS: { codigo: CodigoObjetivo; nome: string; descricao: string }[] = [
  {
    codigo: "naoAtendidas",
    nome: "Atender o máximo",
    descricao: "Penaliza notas sem atribuição, mais ainda as prioritárias",
  },
  { codigo: "prioridade", nome: "Prioridade", descricao: "Notas mais urgentes mais cedo no dia" },
  { codigo: "deslocamento", nome: "Menor deslocamento", descricao: "Menos km rodados" },
  { codigo: "horaExtra", nome: "Menos hora extra", descricao: "Evita passar da jornada normal" },
  {
    codigo: "equilibrio",
    nome: "Equilíbrio de carga",
    descricao: "Distribui o trabalho por igual entre as equipes",
  },
  {
    codigo: "preferenciaHorario",
    nome: "Horário do cliente",
    descricao: "Respeita o horário preferido quando possível",
  },
  {
    codigo: "superqualificacao",
    nome: "Evitar superqualificação",
    descricao: "Não usar equipe muito qualificada em serviço simples",
  },
  {
    codigo: "estabilidade",
    nome: "Estabilidade do plano",
    descricao: "Ao reotimizar, evita mudar a equipe de notas já combinadas",
  },
];

/** Prioridades acima de 6 pesam como P6. */
const PRIORIDADE_MAXIMA = 6;

/**
 * Urgência por prioridade (1 = mais urgente): peso por hora de atraso no dia.
 * P1 = 8, P2 = 4, P3 = 2, P4 = 1, P5 = 0,5, P6+ = 0,25; contínua para prioridades efetivas do SLA (até −2 = 64).
 */
export function urgenciaPorHora(prioridade: number): number {
  return 2 ** (4 - Math.min(PRIORIDADE_MAXIMA, Math.max(PRIORIDADE_MINIMA, prioridade)));
}

/** Valor de uma nota: quanto custa deixá-la sem atribuição (P1 = 270, P2 = 90, P3 = 30, P4 = 10, P5 ≈ 3,3, P6+ ≈ 1,1). */
export function valorNota(prioridade: number): number {
  return 10 * 3 ** (4 - Math.min(PRIORIDADE_MAXIMA, Math.max(PRIORIDADE_MINIMA, prioridade)));
}

export function valorVisita(v: Parada): number {
  return v.notas.reduce((s, n) => s + valorNota(prioridadeDe(n)), 0);
}

export interface CustosRota {
  deslocamento: number;
  prioridade: number;
  horaExtra: number;
  preferenciaHorario: number;
  superqualificacao: number;
  estabilidade: number;
  trabalhoMin: number;
}

/** `anterior`: equipe de cada visita no plano já combinado (para o objetivo de estabilidade). */
export function custosRota(rota: RotaSimulada, anterior?: ReadonlyMap<string, string>): CustosRota {
  let prioridade = 0;
  let preferencia = 0;
  let superq = 0;
  let mudancas = 0;
  for (const p of rota.passos) {
    const antes = anterior?.get(p.visita.id);
    if (antes !== undefined && antes !== rota.recurso.id) mudancas++;
    const horas = (p.inicioMin - rota.recurso.inicioMin) / 60;
    for (const n of p.visita.notas) prioridade += urgenciaPorHora(prioridadeDe(n)) * horas;
    const pref = p.visita.preferencia;
    if (pref) {
      if (p.inicioMin < pref.inicioMin) preferencia += (pref.inicioMin - p.inicioMin) / 60;
      else if (p.inicioMin > pref.fimMin) preferencia += (p.inicioMin - pref.fimMin) / 60;
    }
    for (const h of p.visita.requisitos?.habilidades ?? []) {
      const excesso = (rota.recurso.habilidades[h.codigo] ?? h.nivel) - h.nivel;
      if (excesso > 0) superq += excesso * p.visita.notas.length;
    }
  }
  return {
    deslocamento: rota.km,
    prioridade,
    horaExtra: rota.horaExtraMin / 60,
    preferenciaHorario: preferencia,
    superqualificacao: superq,
    estabilidade: mudancas,
    trabalhoMin: rota.trabalhoMin,
  };
}

export function custosSolucao(
  rotas: CustosRota[],
  naoAtendidas: Iterable<Parada>,
  anterior?: ReadonlyMap<string, string>,
): Custos {
  const c: Custos = {
    naoAtendidas: 0,
    prioridade: 0,
    deslocamento: 0,
    horaExtra: 0,
    equilibrio: 0,
    preferenciaHorario: 0,
    superqualificacao: 0,
    estabilidade: 0,
  };
  for (const r of rotas) {
    c.estabilidade += r.estabilidade;
    c.prioridade += r.prioridade;
    c.deslocamento += r.deslocamento;
    c.horaExtra += r.horaExtra;
    c.preferenciaHorario += r.preferenciaHorario;
    c.superqualificacao += r.superqualificacao;
  }
  for (const v of naoAtendidas) {
    c.naoAtendidas += valorVisita(v);
    // nota que estava combinada e saiu do plano também é uma mudança
    if (anterior?.has(v.id)) c.estabilidade++;
  }
  if (rotas.length > 1) {
    const media = rotas.reduce((s, r) => s + r.trabalhoMin, 0) / rotas.length;
    c.equilibrio = rotas.reduce((s, r) => s + Math.abs(r.trabalhoMin - media), 0) / 60;
  }
  return c;
}
