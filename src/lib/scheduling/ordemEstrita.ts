/**
 * Ordem estrita por prioridade: na rota de cada equipe, todas as P1 vêm antes das P2, que vêm
 * antes das P3… Dentro da mesma prioridade a ordem minimiza o trajeto (vizinho mais próximo +
 * 2-opt, partindo do ponto onde terminou o grupo anterior).
 *
 * As restrições duras continuam valendo (jornada, janela, clima…): se a rota reordenada não couber,
 * saem primeiro as visitas menos prioritárias; depois o motor tenta encaixá-las em outra equipe
 * (também em ordem estrita). O que não couber fica sem atribuição, com o motivo.
 */
import type { LatLng, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import type { DistanciaFn } from "@/lib/routing/distance";
import { otimizarOrdem } from "@/lib/routing/optimize";
import { criarRecurso, type Contexto, type Recurso } from "./contexto";
import type { Violacao } from "./modelo";
import {
  MOTIVO_POR_CODIGO,
  verificarCompatibilidade,
  verificarDependencias,
  verificarRota,
} from "./restricoes";
import { simularRota } from "./simulacao";
import type { Equipe } from "@/lib/domain/types";

/** Reordena as visitas: grupos por prioridade cadastrada, menor trajeto dentro de cada grupo. */
export function ordenarEstrito(
  base: LatLng,
  visitas: Parada[],
  dist: DistanciaFn,
  retornar: boolean,
): Parada[] {
  const grupos = new Map<number, Parada[]>();
  for (const v of visitas) grupos.set(v.prioridade, [...(grupos.get(v.prioridade) ?? []), v]);
  const chaves = [...grupos.keys()].sort((a, b) => a - b);
  const ordem: Parada[] = [];
  let atual: LatLng = base;
  chaves.forEach((k, i) => {
    const ultimo = i === chaves.length - 1;
    const g = otimizarOrdem(atual, grupos.get(k)!, dist, ultimo && retornar, false);
    ordem.push(...g);
    if (g.length) atual = g[g.length - 1]!;
  });
  return ordem;
}

function violacoesDe(r: Recurso, visitas: Parada[], ctx: Contexto): Violacao[] {
  return [
    ...visitas.flatMap((v) => verificarCompatibilidade(v, r, ctx)),
    ...verificarRota(simularRota(r, visitas, ctx), ctx),
  ];
}

/**
 * Aplica a ordem estrita às rotas de um resultado do motor, mantendo todas as restrições duras.
 * `travadas` = visitas que não podem sair da equipe (escolha do planejador).
 */
export function aplicarOrdemEstrita(opts: {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  equipes: Equipe[];
  paradas: ReadonlyMap<string, Parada>;
  travadas: ReadonlySet<string>;
  ctx: Contexto;
}): { rotas: Rotas; naoAtendidas: NaoAtendida[] } {
  const { ctx } = opts;
  const recursos = new Map(opts.equipes.map((e) => [e.id, criarRecurso(e, ctx.cfg)]));
  const ordenar = (eqId: string, vs: Parada[]) =>
    ordenarEstrito(recursos.get(eqId)!.equipe.base, vs, ctx.dist, ctx.cfg.retornarBase);
  const rotas: Record<string, Parada[]> = {};
  const removidas: Parada[] = [];

  for (const [eqId, ids] of Object.entries(opts.rotas)) {
    const r = recursos.get(eqId);
    const visitas = ids.map((id) => opts.paradas.get(id)).filter((p): p is Parada => !!p);
    if (!r) {
      rotas[eqId] = visitas;
      continue;
    }
    let atual = ordenar(eqId, visitas);
    // Não coube na ordem estrita: tira a menos prioritária (do fim da rota) até caber.
    while (violacoesDe(r, atual, ctx).length) {
      const livres = atual.filter((v) => !opts.travadas.has(v.id));
      if (!livres.length) break;
      const sai = livres[livres.length - 1]!;
      removidas.push(sai);
      atual = ordenar(
        eqId,
        atual.filter((v) => v !== sai),
      );
    }
    rotas[eqId] = atual;
  }

  // Tenta encaixar o que saiu em alguma equipe (a de menor km adicional), sempre em ordem estrita.
  const motivos = new Map<string, Violacao[]>();
  for (const v of [...removidas].sort((a, b) => a.prioridade - b.prioridade)) {
    let melhor: { eq: string; rota: Parada[]; km: number } | null = null;
    const falhas: Violacao[] = [];
    for (const [eqId, r] of recursos) {
      const cand = ordenar(eqId, [...(rotas[eqId] ?? []), v]);
      const vio = violacoesDe(r, cand, ctx);
      if (vio.length) {
        falhas.push(vio.find((x) => x.visitaId === v.id) ?? vio[0]!);
        continue;
      }
      const km = simularRota(r, cand, ctx).km - simularRota(r, rotas[eqId] ?? [], ctx).km;
      if (!melhor || km < melhor.km) melhor = { eq: eqId, rota: cand, km };
    }
    if (melhor) rotas[melhor.eq] = melhor.rota;
    else motivos.set(v.id, falhas);
  }

  // Dependências entre equipes: se a ordem estrita quebrar alguma, volta a rota original daquela equipe.
  const sims = () =>
    Object.entries(rotas)
      .filter(([id]) => recursos.has(id))
      .map(([id, vs]) => simularRota(recursos.get(id)!, vs, ctx));
  const programaveis = new Set(opts.paradas.keys());
  for (const dep of verificarDependencias(sims(), programaveis)) {
    const eqId = Object.keys(rotas).find((id) => rotas[id]!.some((v) => v.id === dep.visitaId));
    if (eqId)
      rotas[eqId] = (opts.rotas[eqId] ?? []).map((id) => opts.paradas.get(id)!).filter(Boolean);
  }

  const resultado: Rotas = {};
  for (const [id, vs] of Object.entries(rotas)) resultado[id] = vs.map((v) => v.id);
  const atribuidas = new Set(Object.values(resultado).flat());
  const novas: NaoAtendida[] = [];
  for (const [id, falhas] of motivos) {
    if (atribuidas.has(id)) continue;
    const codigo = falhas[0]?.codigo ?? "SEM_EQUIPE";
    novas.push({
      idEquipamento: id,
      motivo: MOTIVO_POR_CODIGO[codigo],
      detalhes: falhas.map((f) => f.mensagem),
    });
  }
  return {
    rotas: resultado,
    naoAtendidas: [...opts.naoAtendidas.filter((n) => !atribuidas.has(n.idEquipamento)), ...novas],
  };
}
