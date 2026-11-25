import type { Violacao } from "../modelo";
import type { RestricaoDura } from "./tipos";

/**
 * A equipe precisa carregar os materiais exigidos. Equipe sem estoque informado
 * = estoque não controlado (não restringe).
 */
export const restricaoMaterial: RestricaoDura = {
  codigo: "MATERIAL",
  descricao: "Material ou peça necessária",
  compatibilidade(visita, recurso) {
    const estoque = recurso.estoque;
    if (!estoque) return null;
    const faltando = (visita.requisitos?.materiais ?? []).filter(
      (m) => (estoque[m.codigo] ?? 0) < m.quantidade,
    );
    if (!faltando.length) return null;
    const lista = faltando
      .map((m) => `${m.quantidade}× ${m.codigo} (tem ${estoque[m.codigo] ?? 0})`)
      .join(", ");
    return {
      codigo: "MATERIAL",
      visitaId: visita.id,
      mensagem: `${recurso.equipe.nome}: sem ${lista}`,
    };
  },
  rota(rota) {
    const estoque = rota.recurso.estoque;
    if (!estoque) return [];
    const usado = new Map<string, number>();
    const violacoes: Violacao[] = [];
    for (const p of rota.passos) {
      for (const m of p.visita.requisitos?.materiais ?? []) {
        const total = (usado.get(m.codigo) ?? 0) + m.quantidade;
        usado.set(m.codigo, total);
        if (total > (estoque[m.codigo] ?? 0))
          violacoes.push({
            codigo: "MATERIAL",
            visitaId: p.visita.id,
            mensagem: `${rota.recurso.equipe.nome}: estoque de ${m.codigo} esgotado na rota`,
          });
      }
    }
    return violacoes;
  },
};
