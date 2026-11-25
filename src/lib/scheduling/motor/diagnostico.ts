import type { MotivoNaoAtendida, NaoAtendida, Parada } from "@/lib/domain/types";
import type { CodigoRestricao, Violacao } from "../modelo";
import { MOTIVO_POR_CODIGO, RESTRICOES } from "../restricoes";
import type { EstadoSolucao } from "./estado";

const ORDEM: CodigoRestricao[] = [...RESTRICOES.map((r) => r.codigo), "DEPENDENCIA", "SEM_EQUIPE"];

/**
 * Explica por que uma visita não coube: para cada equipe, a restrição estática que bloqueia
 * ou, se for compatível, a violação da melhor posição possível na rota atual.
 * O motivo principal é o código mais frequente entre as equipes (desempate pela ordem de RESTRICOES).
 */
export function diagnosticarNaoAtendida(estado: EstadoSolucao, v: Parada): NaoAtendida {
  if (!estado.recursos.length) return { idEquipamento: v.id, motivo: "Sem equipe disponível" };
  const contagem = new Map<CodigoRestricao, number>();
  const detalhes: string[] = [];
  for (const r of estado.recursos) {
    const travada = estado.travadas.get(v.id);
    if (travada !== undefined && travada !== r.id) continue;
    let violacao: Violacao | undefined = estado.compatibilidade(v, r)[0];
    if (!violacao) {
      const rota = estado.rota(r.id);
      let menor: Violacao[] | null = null;
      for (let pos = 0; pos <= rota.length; pos++) {
        const a = estado.avaliar(r, [...rota.slice(0, pos), v, ...rota.slice(pos)]);
        if (!menor || a.violacoes.length < menor.length) menor = a.violacoes;
        if (!a.violacoes.length) break;
      }
      violacao = menor?.find((x) => x.visitaId === v.id) ?? menor?.[0];
    }
    if (!violacao)
      violacao = {
        codigo: "DEPENDENCIA",
        mensagem: `${r.equipe.nome}: dependência entre notas impede o horário`,
      };
    contagem.set(violacao.codigo, (contagem.get(violacao.codigo) ?? 0) + 1);
    detalhes.push(
      violacao.mensagem.startsWith(r.equipe.nome)
        ? violacao.mensagem
        : `${r.equipe.nome}: ${violacao.mensagem}`,
    );
  }
  let principal: CodigoRestricao = "SEM_EQUIPE";
  let max = 0;
  for (const c of ORDEM) {
    const n = contagem.get(c) ?? 0;
    if (n > max) {
      max = n;
      principal = c;
    }
  }
  const motivo: MotivoNaoAtendida = MOTIVO_POR_CODIGO[principal];
  return { idEquipamento: v.id, motivo, detalhes };
}
