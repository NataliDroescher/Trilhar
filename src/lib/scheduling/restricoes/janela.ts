import { minParaHora } from "@/lib/routing/metrics";
import type { Violacao } from "../modelo";
import type { RestricaoDura } from "./tipos";

/** O serviço precisa começar (ou terminar, se `ateConclusao`) dentro da janela da nota. */
export const restricaoJanela: RestricaoDura = {
  codigo: "JANELA",
  descricao: "Janela de tempo da nota",
  rota(rota) {
    const violacoes: Violacao[] = [];
    for (const p of rota.passos) {
      const j = p.visita.janela;
      if (!j) continue;
      const limite = j.ateConclusao ? p.fimMin : p.inicioMin;
      if (limite > j.fimMin + 1e-9)
        violacoes.push({
          codigo: "JANELA",
          visitaId: p.visita.id,
          mensagem: `${rota.recurso.equipe.nome}: ${j.ateConclusao ? "terminaria" : "começaria"} às ${minParaHora(limite)}, janela ${minParaHora(j.inicioMin)}–${minParaHora(j.fimMin)}`,
        });
    }
    return violacoes;
  },
};
