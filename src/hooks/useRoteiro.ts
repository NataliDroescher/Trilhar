import { useMemo } from "react";
import type { Equipe, Parada } from "@/lib/domain/types";
import { provedorLinhaReta } from "@/lib/routing/distance";
import { calcularMetricas, type MetricasRota } from "@/lib/routing/metrics";
import { mapaAtribuicao, useAppStore } from "@/store/useAppStore";

export function useParadasPorId() {
  const dataset = useAppStore((s) => s.dataset);
  return useMemo(() => new Map((dataset?.paradas ?? []).map((p) => [p.id, p])), [dataset]);
}

export function useAtribuicoes() {
  const rotas = useAppStore((s) => s.rotas);
  return useMemo(() => mapaAtribuicao(rotas), [rotas]);
}

export function useDistancia() {
  const fator = useAppStore((s) => s.cfg.fatorCorrecao);
  return useMemo(() => provedorLinhaReta(fator).distanciaKm, [fator]);
}

export interface RoteiroEquipe {
  equipe: Equipe;
  paradas: Parada[];
  metricas: MetricasRota;
}

export function useRoteiros(): RoteiroEquipe[] {
  const equipes = useAppStore((s) => s.equipes);
  const rotas = useAppStore((s) => s.rotas);
  const cfg = useAppStore((s) => s.cfg);
  const porId = useParadasPorId();
  const dist = useDistancia();
  return useMemo(
    () =>
      equipes.map((equipe) => {
        const paradas = (rotas[equipe.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p);
        return { equipe, paradas, metricas: calcularMetricas(equipe, paradas, cfg, dist) };
      }),
    [equipes, rotas, cfg, porId, dist],
  );
}
