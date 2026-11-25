import type { RestricaoDura } from "./tipos";

/** KM total da rota ≤ KM máximo da equipe. */
export const restricaoKm: RestricaoDura = {
  codigo: "KM",
  descricao: "KM máximo da equipe",
  rota(rota) {
    const max = rota.recurso.equipe.kmMax;
    if (rota.km <= max + 1e-9) return [];
    return [
      {
        codigo: "KM",
        mensagem: `${rota.recurso.equipe.nome}: ${rota.km.toFixed(1)} km (limite ${max} km)`,
      },
    ];
  },
};
