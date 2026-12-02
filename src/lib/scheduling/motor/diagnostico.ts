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
  /** Equipes além da distância máxima: só entram no relatório se nenhuma estiver no raio. */
  const foraDoRaio: string[] = [];
  /** Equipes de outras regiões: não são candidatas (as rotas se cruzariam). */
  let outrasRegioes = 0;
  for (const r of estado.recursos) {
    const travada = estado.travadas.get(v.id);
    if (travada !== undefined && travada !== r.id) continue;
    const estaticas = estado.compatibilidade(v, r);
    // Outra região: se a equipe também não poderia por outro motivo (ex.: habilidade), é ele
    // que explica; senão, a equipe só não é candidata porque as rotas se cruzariam.
    let violacao: Violacao | undefined =
      estaticas.find((x) => x.codigo !== "REGIAO") ?? estaticas[0];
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
    if (violacao.codigo === "REGIAO") {
      outrasRegioes++;
      continue;
    }
    contagem.set(violacao.codigo, (contagem.get(violacao.codigo) ?? 0) + 1);
    if (violacao.codigo === "RAIO") foraDoRaio.push(violacao.mensagem);
    else
      detalhes.push(
        violacao.mensagem.startsWith(r.equipe.nome)
          ? violacao.mensagem
          : `${r.equipe.nome}: ${violacao.mensagem}`,
      );
  }
  // Nenhuma equipe alcança (todas bloqueadas pelo raio): pendente "fora do raio", com a base mais próxima.
  const consideradas = [...contagem.values()].reduce((a, b) => a + b, 0);
  if (consideradas > 0 && contagem.get("RAIO") === consideradas) {
    const perto = estado.recursos
      .map((r) => ({ r, d: estado.ctx.dist(r.equipe.base, v) }))
      .sort((a, b) => a.d - b.d)[0]!;
    return {
      idEquipamento: v.id,
      motivo: "Fora do raio de todas as equipes",
      detalhes: [
        `Base mais próxima: ${perto.r.equipe.nome} a ${perto.d.toFixed(1)} km` +
          (perto.r.raioMaxKm !== undefined ? ` (máximo ${perto.r.raioMaxKm} km)` : ""),
      ],
    };
  }
  // Há equipe no raio: o motivo é o que impediu essas equipes (as de longe nem são candidatas).
  if (foraDoRaio.length) contagem.delete("RAIO");
  if (outrasRegioes)
    detalhes.push(
      `As demais ${outrasRegioes} equipe(s) não podem recebê-la: a nota está fora da região delas e as rotas se cruzariam.`,
    );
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
