import { useEffect, useMemo } from "react";
import type { Parada } from "@/lib/domain/types";
import { horaParaMin } from "@/lib/routing/metrics";
import { previsaoPeriodoFn } from "@/lib/weather/clima.functions";
import { remarcarPorClima } from "@/lib/weather/regras";
import { useAppStore } from "@/store/useAppStore";
import { useParadasPorId } from "./useRoteiro";

/** Dias de previsão consultados para achar o próximo dia bom. */
const HORIZONTE_DIAS = 7;

function somarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Nota barrada pelo clima vai para o próximo dia bom: consulta a previsão dos próximos 7 dias
 * para essas notas e guarda o dia sugerido de cada uma (mostrado na lista de não atendidas).
 * Ela continua pendente; na programação daquele dia, entra pela prioridade normal.
 */
export function useRemarcacaoClima(): void {
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const data = useAppStore((s) => s.programacao.data);
  const cfg = useAppStore((s) => s.cfg);
  const equipes = useAppStore((s) => s.equipes);
  const porId = useParadasPorId();

  const barradas = useMemo(
    () =>
      naoAtendidas
        .filter((n) => n.motivo === "Restrição climática")
        .map((n) => porId.get(n.idEquipamento))
        .filter((p): p is Parada => !!p?.requisitos?.clima),
    [naoAtendidas, porId],
  );

  useEffect(() => {
    if (!barradas.length) {
      if (Object.keys(useAppStore.getState().remarcacoesClima).length)
        useAppStore.getState().setRemarcacoesClima({});
      return;
    }
    let cancelado = false;
    const inicio = horaParaMin(cfg.horaInicio);
    const jornada = Math.max(8, ...equipes.filter((e) => e.ativa).map((e) => e.jornadaHoras));
    const t = setTimeout(async () => {
      try {
        const previsoes = await previsaoPeriodoFn({
          data: {
            inicio: somarDias(data, 1),
            fim: somarDias(data, HORIZONTE_DIAS),
            locais: barradas.map((p) => ({ lat: p.lat, lng: p.lng })),
          },
        });
        if (cancelado) return;
        const r = remarcarPorClima(barradas, previsoes, {
          inicioMin: inicio,
          fimMin: inicio + jornada * 60,
        });
        useAppStore
          .getState()
          .setRemarcacoesClima(Object.fromEntries(r.map((x) => [x.visitaId, x.dia])));
      } catch {
        /* sem previsão de vários dias: a lista só mostra o motivo */
      }
    }, 1000);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [barradas, data, cfg.horaInicio, equipes]);
}
