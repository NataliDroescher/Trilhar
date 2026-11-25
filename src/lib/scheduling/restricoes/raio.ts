import type { RestricaoDura } from "./tipos";

/** A visita precisa estar dentro do raio máximo a partir da base da equipe. */
export const restricaoRaio: RestricaoDura = {
  codigo: "RAIO",
  descricao: "Raio máximo de deslocamento",
  compatibilidade(visita, recurso, ctx) {
    if (recurso.raioMaxKm === undefined) return null;
    const d = ctx.dist(recurso.equipe.base, visita);
    if (d <= recurso.raioMaxKm + 1e-9) return null;
    return {
      codigo: "RAIO",
      visitaId: visita.id,
      mensagem: `${recurso.equipe.nome}: ${d.toFixed(1)} km da base (raio ${recurso.raioMaxKm} km)`,
    };
  },
};
