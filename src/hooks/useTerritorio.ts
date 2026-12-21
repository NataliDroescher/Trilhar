import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Localizacoes } from "@/lib/territorio/localizador";
import { localizarPontosFn } from "@/lib/territorio/territorio.functions";
import { useAppStore } from "@/store/useAppStore";

/**
 * Descobre a cidade e o bairro de cada equipamento pela coordenada (IBGE; bairro pelo arquivo
 * de bairros ou OpenStreetMap). Só pede o que ainda não está guardado; quando o servidor avisa
 * que ficaram pontos pendentes (limite do OpenStreetMap), pede de novo em seguida.
 */
export function useTerritorio(): void {
  const dataset = useAppStore((s) => s.dataset);
  const localizacoes = useAppStore((s) => s.localizacoes);
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    const vistos = new Set<string>();
    const faltam = (dataset?.paradas ?? [])
      .map((p) => ({ id: p.idEquipamento ?? p.id, lat: p.lat, lng: p.lng }))
      .filter((p) => {
        if (vistos.has(p.id)) return false;
        vistos.add(p.id);
        const l = localizacoes[p.id];
        return !l?.cidade || l.bairro === undefined;
      });
    if (!faltam.length) return;
    let cancelado = false;
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(async () => {
      try {
        const r = await localizarPontosFn({ data: { pontos: faltam } });
        if (cancelado) return;
        const patch: Localizacoes = {};
        for (const p of r.pontos) {
          if (!p.cidade) continue;
          // bairro pendente fica de fora (ausente = consultar de novo na próxima rodada)
          patch[p.id] = p.bairroPendente
            ? { cidade: p.cidade }
            : { cidade: p.cidade, bairro: p.bairro };
        }
        if (Object.keys(patch).length) useAppStore.getState().setLocalizacoes(patch);
        if (r.pendentes > 0) relogio = setTimeout(() => setRodada((v) => v + 1), 2000);
        else if (r.aviso) toast.warning("Cidade e bairro", { description: r.aviso });
      } catch (e) {
        if (!cancelado)
          toast.warning("Cidade e bairro indisponíveis", {
            description: `${e instanceof Error ? e.message : String(e)}. Sem eles, a regra de uma equipe por cidade não é aplicada.`,
          });
      }
    }, 800);
    return () => {
      cancelado = true;
      clearTimeout(t);
      clearTimeout(relogio);
    };
    // localizacoes fica de fora de propósito: cada resposta atualiza o estado e não deve
    // disparar outra consulta igual; a próxima rodada vem por `rodada`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset, rodada]);
}
