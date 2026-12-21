import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { LatLng, Parada } from "@/lib/domain/types";
import {
  assinaturaBloqueios,
  chaveDesvio as chave,
  bloqueiosDoDia,
  poligonosEvitar,
  trechosComBloqueio,
} from "@/lib/travel/ajustes";
import { dataLocal } from "@/lib/travel/cliente";
import { bloqueiosMapaFn, desviosFn } from "@/lib/travel/viagem.functions";
import { provedorEfetivo, useAppStore } from "@/store/useAppStore";
import { useParadasPorId } from "./useRoteiro";

const RELEITURA_MAPA_MS = 15 * 60_000;

/**
 * Vias fechadas:
 * 1. lê o mapa público de interdições ao abrir e a cada 15 minutos (os bloqueios automáticos
 *    são trocados pelos do mapa; os cadastrados à mão ficam);
 * 2. para os trechos das rotas que atravessam um bloqueio, pede ao servidor o desvio real
 *    pelas ruas (OpenRouteService com áreas a evitar) e guarda: tempos, km e alertas passam a
 *    usar a rota de verdade. Sem ORS configurado, fica a estimativa de minutos do bloqueio.
 */
export function useViasFechadas(): void {
  const [releitura, setReleitura] = useState(0);
  useEffect(() => {
    let cancelado = false;
    bloqueiosMapaFn({ data: { forcar: false } })
      .then((r) => {
        if (cancelado) return;
        useAppStore
          .getState()
          .substituirBloqueiosAutomaticos(r.bloqueios, { obtidoEm: r.obtidoEm, aviso: r.aviso });
        if (r.aviso) toast.warning("Mapa de interdições", { description: r.aviso });
      })
      .catch(() => undefined);
    const t = setTimeout(() => setReleitura((v) => v + 1), RELEITURA_MAPA_MS);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [releitura]);

  const rotas = useAppStore((s) => s.rotas);
  const equipes = useAppStore((s) => s.equipes);
  const bloqueios = useAppStore((s) => s.ajustesViagem.bloqueios);
  const desvios = useAppStore((s) => s.ajustesViagem.desviosReais);
  const data = useAppStore((s) => s.programacao.data);
  const retornar = useAppStore((s) => s.cfg.retornarBase);
  const provedor = useAppStore(provedorEfetivo);
  const porId = useParadasPorId();
  const [novaRodada, setNovaRodada] = useState(0);

  const pedido = useMemo(() => {
    if (provedor === "linha_reta") return null;
    const dia = dataLocal(data);
    const doDia = bloqueiosDoDia(bloqueios, dia);
    if (!doDia.length) return null;
    const assinatura = assinaturaBloqueios(bloqueios, dia);
    // Para achar os trechos, o bloqueio vale o dia inteiro (o desvio real independe do horário).
    const diaTodo = doDia.map((b) => ({
      ...b,
      inicio: "2000-01-01T00:00",
      fim: "2999-12-31T23:59",
    }));
    const pernas: [LatLng, LatLng, number][] = [];
    for (const e of equipes) {
      const ps = (rotas[e.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p);
      const pts: LatLng[] = [e.base, ...ps, ...(retornar && ps.length ? [e.base] : [])];
      for (let i = 0; i < pts.length - 1; i++)
        pernas.push([
          { lat: pts[i]!.lat, lng: pts[i]!.lng },
          { lat: pts[i + 1]!.lat, lng: pts[i + 1]!.lng },
          0,
        ]);
    }
    const conhecidos = desvios?.assinatura === assinatura ? desvios.trechos : {};
    const trechos = trechosComBloqueio(pernas, { bloqueios: diaTodo }, dia).filter(
      (t) => !(chave(t.a, t.b) in conhecidos),
    );
    if (!trechos.length) return null;
    return { assinatura, trechos, evitar: poligonosEvitar(bloqueios, dia).slice(0, 200) };
  }, [provedor, data, bloqueios, equipes, rotas, porId, retornar, desvios]);

  useEffect(() => {
    if (!pedido) return;
    let cancelado = false;
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(async () => {
      try {
        const r = await desviosFn({ data: { trechos: pedido.trechos, evitar: pedido.evitar } });
        if (cancelado) return;
        if (Object.keys(r.desvios).length)
          useAppStore.getState().juntarDesviosReais(pedido.assinatura, r.desvios);
        if (r.aviso) toast.warning("Desvio de vias fechadas", { description: r.aviso });
        else if (r.pendentes) relogio = setTimeout(() => setNovaRodada((v) => v + 1), 65_000);
      } catch {
        /* sem desvio real: segue a estimativa */
      }
    }, 1500);
    return () => {
      cancelado = true;
      clearTimeout(t);
      clearTimeout(relogio);
    };
  }, [pedido, novaRodada]);
}
