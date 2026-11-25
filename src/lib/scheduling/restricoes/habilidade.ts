import type { RestricaoDura } from "./tipos";

/** A equipe precisa ter cada habilidade exigida no nível mínimo. */
export const restricaoHabilidade: RestricaoDura = {
  codigo: "HABILIDADE",
  descricao: "Habilidade ou certificação exigida",
  compatibilidade(visita, recurso) {
    const faltando = (visita.requisitos?.habilidades ?? []).filter(
      (h) => (recurso.habilidades[h.codigo] ?? 0) < h.nivel,
    );
    if (!faltando.length) return null;
    const lista = faltando
      .map((h) => `${h.codigo} nível ${h.nivel} (tem ${recurso.habilidades[h.codigo] ?? 0})`)
      .join(", ");
    return {
      codigo: "HABILIDADE",
      visitaId: visita.id,
      mensagem: `${recurso.equipe.nome}: falta ${lista}`,
    };
  },
};
