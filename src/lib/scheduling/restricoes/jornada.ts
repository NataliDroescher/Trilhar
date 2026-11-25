import type { RestricaoDura } from "./tipos";

/** Tempo de trabalho (deslocamento + serviço + espera) ≤ jornada + hora extra permitida. */
export const restricaoJornada: RestricaoDura = {
  codigo: "JORNADA",
  descricao: "Jornada máxima da equipe",
  rota(rota) {
    const limite = rota.recurso.jornadaMin + rota.recurso.horaExtraMaxMin;
    if (rota.trabalhoMin <= limite + 1e-9) return [];
    const ultima = rota.passos[rota.passos.length - 1];
    return [
      {
        codigo: "JORNADA",
        visitaId: ultima?.visita.id,
        mensagem: `${rota.recurso.equipe.nome}: ${Math.round(rota.trabalhoMin)} min de trabalho (limite ${Math.round(limite)} min)`,
      },
    ];
  },
};
