import type { Configuracao, Equipe, Parada, Rotas } from "@/lib/domain/types";
import type { DistanciaFn } from "./distance";
import { otimizarOrdem } from "./optimize";

/**
 * Move uma parada (arrastar e soltar) para a equipe de destino na posição indicada,
 * sem reotimizar. Funciona tanto para reordenar dentro da mesma equipe quanto para trocar de equipe.
 */
export function moverParada(rotas: Rotas, id: string, equipeDestino: string, indice: number): Rotas {
  const novas: Rotas = {};
  for (const [k, v] of Object.entries(rotas)) novas[k] = v.filter((x) => x !== id);
  const destino = [...(novas[equipeDestino] ?? [])];
  const pos = Math.max(0, Math.min(indice, destino.length));
  destino.splice(pos, 0, id);
  novas[equipeDestino] = destino;
  return novas;
}

/**
 * Atribui equipamentos a uma equipe: retira-os de outras equipes, junta à rota atual
 * e reotimiza a ordem das paradas da equipe.
 */
export function atribuirManual(
  rotas: Rotas,
  ids: string[],
  equipe: Equipe,
  paradas: Map<string, Parada>,
  cfg: Configuracao,
  dist: DistanciaFn,
): Rotas {
  const conjunto = new Set(ids);
  const novas: Rotas = {};
  for (const [k, v] of Object.entries(rotas)) novas[k] = v.filter((id) => !conjunto.has(id));
  const lista = [...(novas[equipe.id] ?? []), ...ids]
    .map((id) => paradas.get(id))
    .filter((p): p is Parada => !!p);
  novas[equipe.id] = otimizarOrdem(equipe.base, lista, dist, cfg.retornarBase).map((p) => p.id);
  return novas;
}
