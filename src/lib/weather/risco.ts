/**
 * Risco climático em rotas já montadas e proposta de reagendamento.
 *
 * Quando a previsão muda, visitas já atribuídas podem passar a violar o limite climático.
 * `avaliarRiscoClimatico` aponta quais; `proporReagendamento` tenta encaixá-las de novo
 * mexendo o mínimo no plano: todas as demais visitas ficam travadas nas suas equipes e na
 * mesma ordem, e só as visitas em risco são reinseridas (no mesmo dia, em outro horário ou
 * outra equipe). O que não couber fica sem atribuição com o motivo "Restrição climática".
 */
import type { Configuracao, Equipe, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import { programar } from "@/lib/scheduling";
import { criarRecurso, type Contexto } from "@/lib/scheduling/contexto";
import { perfilPorId } from "@/lib/scheduling/perfis";
import { restricaoClima } from "@/lib/scheduling/restricoes/clima";
import { simularRota } from "@/lib/scheduling/simulacao";
import type { DistanciaFn } from "@/lib/routing/distance";
import {
  avisosDaVisita,
  LIMIARES_CHUVA_PADRAO,
  type AvisoClima,
  type LimiaresChuvaForte,
} from "./regras";

export interface RiscoClimatico {
  visitaId: string;
  equipeId: string;
  mensagem: string;
}

export function avaliarRiscoClimatico(
  rotas: Rotas,
  paradas: ReadonlyMap<string, Parada>,
  equipes: Equipe[],
  ctx: Contexto,
): RiscoClimatico[] {
  if (!ctx.clima) return [];
  const riscos: RiscoClimatico[] = [];
  for (const e of equipes) {
    const visitas = (rotas[e.id] ?? [])
      .map((id) => paradas.get(id))
      .filter((p): p is Parada => !!p);
    if (!visitas.some((v) => v.requisitos?.clima)) continue;
    const sim = simularRota(criarRecurso(e, ctx.cfg), visitas, ctx);
    for (const v of restricaoClima.rota!(sim, ctx))
      if (v.visitaId) riscos.push({ visitaId: v.visitaId, equipeId: e.id, mensagem: v.mensagem });
  }
  return riscos;
}

export interface Movimento {
  visitaId: string;
  de: string;
  /** Equipe de destino, ou null se ficou sem atribuição. */
  para: string | null;
}

export interface PropostaReagendamento {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  movimentos: Movimento[];
}

export function proporReagendamento(opts: {
  rotas: Rotas;
  paradas: ReadonlyMap<string, Parada>;
  equipes: Equipe[];
  riscos: RiscoClimatico[];
  cfg: Configuracao;
  dist: DistanciaFn;
  ctx: Contexto;
}): PropostaReagendamento {
  const emRisco = new Set(opts.riscos.map((r) => r.visitaId));
  const fixas: Record<string, Parada[]> = {};
  for (const e of opts.equipes)
    fixas[e.id] = (opts.rotas[e.id] ?? [])
      .filter((id) => !emRisco.has(id))
      .map((id) => opts.paradas.get(id))
      .filter((p): p is Parada => !!p);
  const candidatas = [...emRisco].map((id) => opts.paradas.get(id)).filter((p): p is Parada => !!p);
  // Só inserção (sem busca local): as rotas existentes mantêm a ordem — estabilidade do plano.
  const r = programar(
    {
      paradas: candidatas,
      equipes: opts.equipes,
      fixas,
      cfg: opts.cfg,
      dist: opts.dist,
      viagem: opts.ctx.viagem,
      clima: opts.ctx.clima,
      folgaViagem: opts.ctx.folgaViagem,
      agora: opts.ctx.agora,
    },
    perfilPorId("otimizado"),
    { maxIteracoes: 0 },
  );
  const destino = new Map<string, string>();
  for (const [eq, ids] of Object.entries(r.rotas)) ids.forEach((id) => destino.set(id, eq));
  return {
    rotas: r.rotas,
    naoAtendidas: r.naoAtendidas,
    movimentos: opts.riscos.map((x) => ({
      visitaId: x.visitaId,
      de: x.equipeId,
      para: destino.get(x.visitaId) ?? null,
    })),
  };
}

/**
 * Avisos de clima das rotas montadas (não bloqueiam): chance de chuva em termografia/ultrassom
 * (até 30%) e alerta de chuva intensa para qualquer serviço, no horário previsto de cada visita.
 */
export function avaliarAvisosClima(
  rotas: Rotas,
  paradas: ReadonlyMap<string, Parada>,
  equipes: Equipe[],
  ctx: Contexto,
  limiares: LimiaresChuvaForte = LIMIARES_CHUVA_PADRAO,
): AvisoClima[] {
  if (!ctx.clima) return [];
  const r: AvisoClima[] = [];
  for (const e of equipes) {
    const visitas = (rotas[e.id] ?? [])
      .map((id) => paradas.get(id))
      .filter((p): p is Parada => !!p);
    if (!visitas.length) continue;
    const sim = simularRota(criarRecurso(e, ctx.cfg), visitas, ctx);
    for (const p of sim.passos)
      for (const a of avisosDaVisita(p.visita, p.inicioMin, p.fimMin, ctx.clima, limiares))
        r.push({ ...a, equipeId: e.id });
  }
  return r;
}
