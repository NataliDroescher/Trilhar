import type { RestricaoDura } from "./tipos";

/**
 * A visita só pode ir para a equipe dona da região (convexa) em que ela está: é o que garante
 * que rotas de equipes diferentes não se cruzam. As regiões vêm de src/lib/scheduling/regioes.ts.
 */
export const restricaoRegiao: RestricaoDura = {
  codigo: "REGIAO",
  descricao: "Região da equipe (rotas sem cruzamento)",
  compatibilidade(visita, recurso, ctx) {
    const dona = ctx.regiao?.get(visita.id);
    if (dona === undefined || dona === recurso.id) return null;
    return {
      codigo: "REGIAO",
      visitaId: visita.id,
      mensagem: `${recurso.equipe.nome}: a nota está na região de outra equipe (as rotas se cruzariam)`,
    };
  },
};
