import { minParaHora } from "@/lib/routing/metrics";
import type { Violacao } from "../modelo";
import type { RestricaoDura } from "./tipos";

/** O destino não pode estar dentro de um bloqueio cadastrado pelo planejador no horário da viagem. */
export const restricaoAcesso: RestricaoDura = {
  codigo: "ACESSO",
  descricao: "Acesso bloqueado (via ou área interditada)",
  rota(rota) {
    const violacoes: Violacao[] = [];
    for (const p of rota.passos)
      if (p.viagem.bloqueio)
        violacoes.push({
          codigo: "ACESSO",
          visitaId: p.visita.id,
          mensagem: `${rota.recurso.equipe.nome}: acesso bloqueado às ${minParaHora(p.partidaMin)} (${p.viagem.bloqueio})`,
        });
    return violacoes;
  },
};
