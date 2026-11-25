import { useEffect } from "react";
import { toast } from "sonner";
import { carregarPrevisao } from "@/lib/weather/cliente";
import { previsaoClimaFn } from "@/lib/weather/clima.functions";
import { useAppStore } from "@/store/useAppStore";
import { useParadas } from "./useRoteiro";

/**
 * Mantém carregada a previsão do tempo do dia programado para as visitas com limite climático.
 * Sem notas sensíveis ao clima, nada é consultado. A previsão é renovada a cada hora de uso.
 */
export function useClimaDoDia(): void {
  const paradas = useParadas();
  const dia = useAppStore((s) => s.programacao.data);
  const atual = useAppStore((s) => s.previsaoClima);

  useEffect(() => {
    let cancelado = false;
    const t = setTimeout(() => {
      carregarPrevisao(paradas, dia, atual, (p) => previsaoClimaFn({ data: p }))
        .then((prev) => {
          if (cancelado || prev === atual) return;
          useAppStore.getState().setPrevisaoClima(prev);
          if (prev?.aviso) toast.warning("Previsão do tempo", { description: prev.aviso });
        })
        .catch((e: unknown) => {
          if (!cancelado)
            toast.warning("Previsão do tempo indisponível", {
              description: e instanceof Error ? e.message : String(e),
            });
        });
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [paradas, dia, atual]);
}
