import type { RestricaoDura } from "./tipos";

/**
 * Notas que exigem mais de uma equipe ao mesmo tempo. Na operação atual não existe nota
 * assim (confirmado em 2026-12-21), então não há agendamento sincronizado: se a planilha
 * trouxer `equipesNecessarias` > 1, a visita fica sem atribuição automática (o planejador
 * atribui manualmente).
 */
export const restricaoSincronismo: RestricaoDura = {
  codigo: "SINCRONISMO",
  descricao: "Exige mais de uma equipe ao mesmo tempo",
  compatibilidade(visita) {
    const n = visita.requisitos?.equipesNecessarias ?? 1;
    if (n <= 1) return null;
    return {
      codigo: "SINCRONISMO",
      visitaId: visita.id,
      mensagem: `Exige ${n} equipes simultâneas (atribuição manual nesta versão)`,
    };
  },
};
