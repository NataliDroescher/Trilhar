import { useMemo } from "react";
import type { Equipe, Parada } from "@/lib/domain/types";
import { aplicarRequisitosPorTipo } from "@/lib/excel/visitas";
import { aplicarLocalizacao } from "@/lib/territorio/localizador";
import type { MetricasRota } from "@/lib/routing/metrics";
import { criarContexto } from "@/lib/scheduling/contexto";
import { metricasDaRota } from "@/lib/scheduling/metricas";
import { folgaPorSla } from "@/lib/travel/ajustes";
import { dataLocal, montarViagem } from "@/lib/travel/cliente";
import { climaDaPrevisao } from "@/lib/weather/previsao";
import { mapaAtribuicao, useAppStore } from "@/store/useAppStore";

/** Visitas do dataset com os requisitos cadastrados na tela aplicados. */
export function useParadas(): Parada[] {
  const dataset = useAppStore((s) => s.dataset);
  const requisitosTipo = useAppStore((s) => s.requisitosTipo);
  const localizacoes = useAppStore((s) => s.localizacoes);
  return useMemo(
    () =>
      aplicarLocalizacao(
        aplicarRequisitosPorTipo(dataset?.paradas ?? [], requisitosTipo),
        localizacoes,
      ),
    [dataset, requisitosTipo, localizacoes],
  );
}

export function useParadasPorId() {
  const paradas = useParadas();
  return useMemo(() => new Map(paradas.map((p) => [p.id, p])), [paradas]);
}

export function useAtribuicoes() {
  const rotas = useAppStore((s) => s.rotas);
  return useMemo(() => mapaAtribuicao(rotas), [rotas]);
}

/** Viagem do dia: matriz carregada (ou linha reta) + ajustes do planejador. */
export function useViagemDoDia() {
  const matriz = useAppStore((s) => s.matrizViagem);
  const cfg = useAppStore((s) => s.cfg);
  const ajustes = useAppStore((s) => s.ajustesViagem);
  const data = useAppStore((s) => s.programacao.data);
  return useMemo(
    () => montarViagem(matriz?.matriz ?? null, cfg, ajustes, dataLocal(data)),
    [matriz, cfg, ajustes, data],
  );
}

export function useDistancia() {
  return useViagemDoDia().dist;
}

/** Contexto do motor para exibição (mesma simulação usada na programação). */
export function useContextoMotor() {
  const cfg = useAppStore((s) => s.cfg);
  const ajustes = useAppStore((s) => s.ajustesViagem);
  const vd = useViagemDoDia();
  const previsao = useAppStore((s) => s.previsaoClima);
  return useMemo(
    () =>
      criarContexto(cfg, vd.dist, {
        viagem: vd.viagem,
        clima: climaDaPrevisao(previsao),
        folgaViagem: folgaPorSla(ajustes.folgaSla, new Date()),
      }),
    [cfg, vd, ajustes.folgaSla, previsao],
  );
}

export interface RoteiroEquipe {
  equipe: Equipe;
  paradas: Parada[];
  metricas: MetricasRota;
}

export function useRoteiros(): RoteiroEquipe[] {
  const equipes = useAppStore((s) => s.equipes);
  const rotas = useAppStore((s) => s.rotas);
  const porId = useParadasPorId();
  const ctx = useContextoMotor();
  return useMemo(
    () =>
      equipes.map((equipe) => {
        const paradas = (rotas[equipe.id] ?? [])
          .map((id) => porId.get(id))
          .filter((p): p is Parada => !!p);
        return { equipe, paradas, metricas: metricasDaRota(equipe, paradas, ctx) };
      }),
    [equipes, rotas, porId, ctx],
  );
}
