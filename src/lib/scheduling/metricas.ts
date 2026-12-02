import type { Equipe, Parada } from "@/lib/domain/types";
import type { MetricasRota } from "@/lib/routing/metrics";
import { criarRecurso, type Contexto } from "./contexto";
import { verificarCompatibilidade, verificarRota } from "./restricoes";
import { simularRota } from "./simulacao";

/**
 * Métricas de exibição (painel, impressão, Excel) a partir da mesma simulação usada pelo motor.
 * Sem matriz, ajustes, janelas ou almoço, os números são idênticos aos de `calcularMetricas`.
 */
export function metricasDaRota(equipe: Equipe, paradas: Parada[], ctx: Contexto): MetricasRota {
  const recurso = criarRecurso(equipe, ctx.cfg);
  const sim = simularRota(recurso, paradas, ctx);
  const violacoes = verificarRota(sim, ctx);
  const estaticas = paradas.flatMap((v) => verificarCompatibilidade(v, recurso, ctx));
  const outras = [...estaticas, ...violacoes].filter(
    (v) => v.codigo !== "KM" && v.codigo !== "SERVICOS" && v.codigo !== "JORNADA",
  );
  return {
    paradas: paradas.length,
    servicos: sim.servicos,
    kmTotal: sim.km,
    retornoKm: sim.retorno?.km ?? 0,
    deslocamentoMin: sim.deslocamentoMin,
    servicoMin: sim.servicoMin,
    preparoMin: sim.preparoMin,
    tempoTotalMin: sim.trabalhoMin,
    inicioMin: recurso.inicioMin,
    fimMin: sim.fimMin,
    trechos: sim.passos.map((p) => ({
      idEquipamento: p.visita.id,
      distanciaKm: p.viagem.km,
      deslocamentoMin: p.viagem.min,
      chegadaMin: p.chegadaMin,
      saidaMin: p.fimMin,
      inicioServicoMin: p.esperaMin > 0 ? p.inicioMin : undefined,
      ajustes: p.viagem.ajustes,
    })),
    violacoes: {
      servicos: violacoes.some((v) => v.codigo === "SERVICOS"),
      km: violacoes.some((v) => v.codigo === "KM"),
      jornada: violacoes.some((v) => v.codigo === "JORNADA"),
    },
    alertas: outras.map((v) => v.mensagem),
    horaExtraMin: sim.horaExtraMin,
  };
}
