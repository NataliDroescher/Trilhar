import { useMemo } from "react";
import { normalizeKey } from "@/lib/excel/normalize";
import { useAppStore } from "@/store/useAppStore";
import { useEquipesVisiveis } from "./useEquipesVisiveis";
import { useAtribuicoes } from "./useRoteiro";

export function useParadasFiltradas() {
  const dataset = useAppStore((s) => s.dataset);
  const filtros = useAppStore((s) => s.filtros);
  const recorte = useAppStore((s) => s.recorte);
  const visiveis = useEquipesVisiveis();
  const atrib = useAtribuicoes();
  return useMemo(() => {
    const busca = normalizeKey(filtros.busca);
    const soIds = recorte ? new Set(recorte.ids) : null;
    return (dataset?.paradas ?? []).filter((p) => {
      // Menu Equipes: só os pontos das rotas das equipes escolhidas.
      if (visiveis && !visiveis.has(atrib.get(p.id)?.equipeId ?? "")) return false;
      if (soIds && !soIds.has(p.id)) return false;
      if (filtros.prioridades.length && !filtros.prioridades.includes(Math.min(4, p.prioridade)))
        return false;
      if (filtros.tipo && !p.notas.some((n) => n.tipoServico === filtros.tipo)) return false;
      if (filtros.status === "nao" && atrib.has(p.id)) return false;
      if (filtros.status === "sim" && !atrib.has(p.id)) return false;
      if (busca) {
        const alvo = normalizeKey(
          `${p.id} ${p.descricao} ${p.endereco} ${p.notas.map((n) => `${n.id} ${n.tipoServico}`).join(" ")}`,
        );
        if (!alvo.includes(busca)) return false;
      }
      return true;
    });
  }, [dataset, filtros, recorte, atrib, visiveis]);
}
