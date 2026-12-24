/**
 * Árvore região → divisão → equipes para a visualização do painel esquerdo. É só exibição:
 * região e divisão não entram na roteirização nem na aprovação.
 */
import type { Equipe } from "@/lib/domain/types";
import { normalizeKey } from "@/lib/excel/normalize";

export const SEM_REGIAO = "Sem região";
export const SEM_DIVISAO = "Sem divisão";

export interface EquipeNaArvore {
  equipe: Equipe;
  notas: number;
  conflito: boolean;
}

export interface Grupo {
  chave: string;
  nome: string;
  equipes: EquipeNaArvore[];
  notas: number;
  /** Equipes com algum conflito. */
  conflitos: number;
}

export interface GrupoRegiao extends Grupo {
  divisoes: Grupo[];
}

/** Agrupa pelo nome sem diferenciar maiúsculas/acentos; quem está sem nome fica por último. */
function agrupar(
  equipes: EquipeNaArvore[],
  nomeDe: (e: Equipe) => string | undefined,
  semNome: string,
  prefixo = "",
): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const item of equipes) {
    const nome = nomeDe(item.equipe)?.trim();
    const k = nome ? normalizeKey(nome) : "";
    const g = grupos.get(k) ?? {
      chave: `${prefixo}${k}`,
      nome: nome || semNome,
      equipes: [],
      notas: 0,
      conflitos: 0,
    };
    g.equipes.push(item);
    g.notas += item.notas;
    if (item.conflito) g.conflitos++;
    grupos.set(k, g);
  }
  return [...grupos.entries()]
    .sort(([a, x], [b, y]) =>
      !a !== !b ? (a ? -1 : 1) : x.nome.localeCompare(y.nome, "pt-BR", { numeric: true }),
    )
    .map(([, g]) => g);
}

export function agruparPorRegiao(equipes: EquipeNaArvore[]): GrupoRegiao[] {
  const ordenadas = [...equipes].sort((a, b) =>
    a.equipe.nome.localeCompare(b.equipe.nome, "pt-BR", { numeric: true }),
  );
  return agrupar(ordenadas, (e) => e.regiao, SEM_REGIAO).map((r) => ({
    ...r,
    divisoes: agrupar(r.equipes, (e) => e.divisao, SEM_DIVISAO, `${r.chave}/`),
  }));
}
