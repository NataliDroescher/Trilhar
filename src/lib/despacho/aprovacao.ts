/**
 * Aprovação da programação: o resultado do otimizador é só uma sugestão até o planejador
 * aprovar. A aprovação guarda as rotas aprovadas; se o roteiro mudar depois, ela deixa de valer.
 */
import type { Rotas } from "@/lib/domain/types";

export interface Aprovacao {
  /** Quando foi aprovada (ISO). */
  em: string;
  /** Data do atendimento aprovada. */
  data: string;
  rotas: Rotas;
}

export type SituacaoProgramacao = "vazia" | "sugestao" | "rascunho" | "alterada" | "aprovada";

/** Mesmas paradas, nas mesmas equipes e na mesma ordem (equipe sem parada não conta). */
export function mesmasRotas(a: Rotas, b: Rotas): boolean {
  const comParada = (r: Rotas) => Object.keys(r).filter((k) => r[k]!.length > 0);
  const chaves = comParada(a);
  if (chaves.length !== comParada(b).length) return false;
  return chaves.every((k) => {
    const x = a[k]!;
    const y = b[k] ?? [];
    return x.length === y.length && x.every((id, i) => id === y[i]);
  });
}

export function situacaoProgramacao(s: {
  rotas: Rotas;
  previa: unknown;
  aprovacao: Aprovacao | null;
  programacao: { data: string };
}): SituacaoProgramacao {
  if (s.previa) return "sugestao";
  if (!Object.values(s.rotas).some((r) => r.length)) return "vazia";
  if (!s.aprovacao) return "rascunho";
  return s.aprovacao.data === s.programacao.data && mesmasRotas(s.aprovacao.rotas, s.rotas)
    ? "aprovada"
    : "alterada";
}
