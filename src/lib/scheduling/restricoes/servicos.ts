import type { RestricaoDura } from "./tipos";

/** Quantidade de notas na rota ≤ máximo de serviços da equipe. */
export const restricaoServicos: RestricaoDura = {
  codigo: "SERVICOS",
  descricao: "Máximo de serviços da equipe",
  rota(rota) {
    const max = rota.recurso.equipe.maxServicos;
    if (rota.servicos <= max) return [];
    return [
      {
        codigo: "SERVICOS",
        mensagem: `${rota.recurso.equipe.nome}: ${rota.servicos} serviços (limite ${max})`,
      },
    ];
  },
};
