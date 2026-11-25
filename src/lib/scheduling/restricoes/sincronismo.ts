import type { RestricaoDura } from "./tipos";

/**
 * Notas que exigem mais de uma equipe ao mesmo tempo. O modelo de dados já guarda
 * `equipesNecessarias`; o agendamento sincronizado entra na Fase 7. Até lá, essas
 * visitas ficam sem atribuição automática (o planejador atribui manualmente).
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
