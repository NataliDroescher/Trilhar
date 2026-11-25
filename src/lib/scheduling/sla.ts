/**
 * SLA dinâmico: prioridade efetiva = prioridade cadastrada − bônus pela proximidade do prazo.
 *
 * A folga é medida do fim do dia programado até o prazo da nota (dataLimite ou abertura +
 * prazoDias). Quanto menor a folga, maior o bônus — assim uma nota de prioridade média perto de
 * vencer passa à frente de uma de prioridade alta com prazo folgado. Menor número = mais urgente.
 * Não há piso comum: entre notas vencidas a ordem da prioridade cadastrada se mantém
 * (P1 vencida = −1,5 continua à frente de P3 vencida = 0,5), até o limite de −2.
 *
 * Exemplo com as faixas padrão: P3 que vence amanhã → 3 − 1,5 = 1,5 (à frente de P2 folgada);
 * P2 já vencida → 2 − 2,5 = −0,5 (à frente de qualquer P1 dentro do prazo).
 */
import type { Configuracao, Nota, Parada } from "@/lib/domain/types";
import { prazoDaNota } from "@/lib/excel/visitas";

export interface FaixaSla {
  /** Folga máxima (dias) desta faixa: folga ≤ ateDias recebe o bônus. Negativo = já vencida. */
  ateDias: number;
  bonus: number;
}

export const FAIXAS_SLA_PADRAO: FaixaSla[] = [
  { ateDias: 0, bonus: 2.5 }, // vence até o fim do dia programado (ou já venceu)
  { ateDias: 1, bonus: 1.5 },
  { ateDias: 3, bonus: 1 },
  { ateDias: 7, bonus: 0.5 },
];

export const PRIORIDADE_MINIMA = -2;

/** Folga em dias entre o fim do dia programado e o prazo (negativa = vencida). */
export function folgaDias(prazo: Date, dataPlano: Date): number {
  const fimDoDia = new Date(
    dataPlano.getFullYear(),
    dataPlano.getMonth(),
    dataPlano.getDate() + 1,
  ).getTime();
  return (prazo.getTime() - fimDoDia) / 86_400_000;
}

export function bonusSla(folga: number, faixas: FaixaSla[] = FAIXAS_SLA_PADRAO): number {
  for (const f of [...faixas].sort((a, b) => a.ateDias - b.ateDias))
    if (folga <= f.ateDias) return f.bonus;
  return 0;
}

export function prioridadeEfetiva(
  n: Nota,
  dataPlano: Date,
  faixas: FaixaSla[] = FAIXAS_SLA_PADRAO,
): number {
  const prazo = prazoDaNota(n);
  if (!prazo) return n.prioridade;
  return Math.max(PRIORIDADE_MINIMA, n.prioridade - bonusSla(folgaDias(prazo, dataPlano), faixas));
}

/** SLA dinâmico ligado? (padrão: sim, no perfil otimizado) */
export function slaAtivo(cfg: Pick<Configuracao, "slaDinamico">): boolean {
  return cfg.slaDinamico !== false;
}

/**
 * Devolve cópias das visitas com `prioridadeEfetiva` nas notas e na visita (a menor das notas).
 * Os ids não mudam, então o resultado do motor continua apontando para as mesmas visitas.
 */
export function aplicarSla(
  paradas: Parada[],
  dataPlano: Date,
  faixas: FaixaSla[] = FAIXAS_SLA_PADRAO,
): Parada[] {
  return paradas.map((p) => {
    const notas = p.notas.map((n) => ({
      ...n,
      prioridadeEfetiva: prioridadeEfetiva(n, dataPlano, faixas),
    }));
    return { ...p, notas, prioridadeEfetiva: Math.min(...notas.map((n) => n.prioridadeEfetiva)) };
  });
}

/** Prioridade usada pelo motor (efetiva quando calculada, senão a cadastrada). */
export const prioridadeDe = (x: { prioridade: number; prioridadeEfetiva?: number | undefined }) =>
  x.prioridadeEfetiva ?? x.prioridade;
