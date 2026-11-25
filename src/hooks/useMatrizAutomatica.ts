import { useEffect } from "react";
import { toast } from "sonner";
import type { LatLng } from "@/lib/domain/types";
import { obterMatriz } from "@/lib/travel/cliente";
import { chavePonto } from "@/lib/travel/tipos";
import { infoViagemFn, matrizViagemFn } from "@/lib/travel/viagem.functions";
import { provedorEfetivo, useAppStore } from "@/store/useAppStore";

/**
 * Mantém a fonte de distâncias coerente em toda a tela:
 * 1. se o planejador nunca escolheu um provedor, usa o padrão do servidor (TRAVEL_PROVIDER);
 * 2. com ORS/OSRM, carrega a matriz de todos os pontos do dia (bases + visitas), para que
 *    horários, km e reordenações manuais usem as ruas — não só a roteirização automática.
 *    Os pares vêm do cache do navegador/servidor; só o que falta é consultado.
 */
export function useMatrizAutomatica(): void {
  const provedorEscolhido = useAppStore(provedorEfetivo);
  const padraoCarregado = useAppStore((s) => s.provedorPadraoServidor !== null);
  const dataset = useAppStore((s) => s.dataset);
  const equipes = useAppStore((s) => s.equipes);
  const matriz = useAppStore((s) => s.matrizViagem);

  // 1. padrão do servidor
  // Guarda o padrão do servidor sem gravá-lo como escolha do planejador.
  useEffect(() => {
    if (padraoCarregado) return;
    infoViagemFn()
      .then((i) => useAppStore.getState().setProvedorPadraoServidor(i.padrao))
      .catch(() => undefined); // servidor indisponível agora: tenta de novo na próxima abertura
  }, [padraoCarregado]);

  // 2. matriz do dia
  useEffect(() => {
    const provedor = provedorEscolhido;
    if (!provedor || provedor === "linha_reta" || !dataset) return;
    const pontos: LatLng[] = [...equipes.map((e) => e.base), ...dataset.paradas];
    if (matriz?.provedor === provedor) {
      const tem = new Set(matriz.matriz.pontos.map(chavePonto));
      if (pontos.every((p) => tem.has(chavePonto(p)))) return;
    }
    let cancelado = false;
    const cfg = useAppStore.getState().cfg;
    void obterMatriz(pontos, provedor, cfg, (p) => matrizViagemFn({ data: p })).then((md) => {
      if (cancelado) return;
      useAppStore.getState().setMatrizViagem(md);
      if (md.aviso) toast.warning("Tempo de viagem", { description: md.aviso });
    });
    return () => {
      cancelado = true;
    };
  }, [provedorEscolhido, dataset, equipes, matriz]);
}
