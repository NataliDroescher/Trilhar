/**
 * Roteirização de uma região marcada no mapa, sem o planejador escolher equipes:
 *
 * - usa as equipes ativas (ou todas, se nenhuma estiver marcada como ativa);
 * - os equipamentos vão para as equipes mais próximas (agrupamento pela base, regra "por prioridade");
 * - na rota, da maior para a menor prioridade (P1 sempre primeiro; ordem estrita);
 * - nunca passa da jornada nem de outra restrição dura: o que não couber fica sem atribuição;
 * - não desfaz o que já estava roteirizado: as rotas atuais entram como fixas e só os
 *   equipamentos ainda livres da região são distribuídos.
 */
import type { Configuracao, Equipe, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import type { DistanciaFn } from "@/lib/routing/distance";
import type { ClimaFn } from "./contexto";
import { programar } from "./index";
import type { ViagemFn } from "./modelo";

export interface EntradaRegiao {
  selecionadas: Parada[];
  equipes: Equipe[];
  rotasAtuais: Rotas;
  paradasPorId: ReadonlyMap<string, Parada>;
  cfg: Configuracao;
  dist: DistanciaFn;
  viagem?: ViagemFn | undefined;
  clima?: ClimaFn | undefined;
  folgaViagem?: ((v: Parada) => number) | undefined;
  dataPlano?: Date | undefined;
}

export interface ResultadoRegiao {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  /** Equipamentos da região que estavam livres e foram distribuídos agora. */
  distribuidas: string[];
  /** Equipamentos da região que já estavam em alguma rota (mantidos como estavam). */
  jaRoteirizadas: string[];
  equipesUsadas: Equipe[];
}

export function roteirizarRegiao(e: EntradaRegiao): ResultadoRegiao {
  const ativas = e.equipes.filter((x) => x.ativa);
  const equipesUsadas = ativas.length ? ativas : e.equipes;
  const jaAtribuidas = new Set(Object.values(e.rotasAtuais).flat());
  const candidatas = e.selecionadas.filter((p) => !jaAtribuidas.has(p.id));
  const fixas: Record<string, Parada[]> = {};
  for (const eq of equipesUsadas)
    fixas[eq.id] = (e.rotasAtuais[eq.id] ?? [])
      .map((id) => e.paradasPorId.get(id))
      .filter((p): p is Parada => !!p);
  const r = programar({
    paradas: candidatas,
    equipes: equipesUsadas,
    fixas,
    cfg: { ...e.cfg, perfilId: "prioridade", ordemEstritaPrioridade: true },
    dist: e.dist,
    viagem: e.viagem,
    clima: e.clima,
    folgaViagem: e.folgaViagem,
    dataPlano: e.dataPlano,
  });
  const candidatasIds = new Set(candidatas.map((p) => p.id));
  return {
    rotas: r.rotas,
    naoAtendidas: r.naoAtendidas.filter((n) => candidatasIds.has(n.idEquipamento)),
    distribuidas: candidatas.map((p) => p.id),
    jaRoteirizadas: e.selecionadas.filter((p) => jaAtribuidas.has(p.id)).map((p) => p.id),
    equipesUsadas,
  };
}
