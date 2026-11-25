import { minParaHora } from "@/lib/routing/metrics";
import type { RestricaoDura } from "./tipos";

/** O intervalo (almoço) precisa caber dentro da faixa definida para a equipe. */
export const restricaoIntervalo: RestricaoDura = {
  codigo: "INTERVALO",
  descricao: "Intervalo de almoço",
  rota(rota) {
    if (!rota.almocoPendente || !rota.recurso.almoco) return [];
    const a = rota.recurso.almoco;
    return [
      {
        codigo: "INTERVALO",
        mensagem: `${rota.recurso.equipe.nome}: almoço não cabe entre ${minParaHora(a.inicioMin)} e ${minParaHora(a.fimMin)}`,
      },
    ];
  },
};
