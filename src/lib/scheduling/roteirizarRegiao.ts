/**
 * Roteirização de uma região marcada no mapa:
 *
 * - usa as equipes ativas (ou todas, se nenhuma estiver marcada como ativa); o planejador pode
 *   limitar a quantas equipes atendem (K): ficam as K que mais alcançam a seleção;
 * - as notas são divididas em regiões convexas, uma por equipe (regioes.ts), dentro do raio
 *   máximo (cfg.raioMaxBaseKm): rotas de equipes diferentes não se cruzam;
 * - a prioridade decide quem entra quando falta capacidade (P1 primeiro); a ordem de visita é o
 *   menor trajeto, sem zigue-zague (a ordem estrita só vale se o planejador ligar);
 * - nunca passa da jornada nem de outra restrição dura: o que não couber fica sem atribuição;
 * - não desfaz o que já estava roteirizado: as rotas atuais entram como fixas e só os
 *   equipamentos ainda livres da região são distribuídos. No fim, o plano inteiro (inclusive
 *   rotas de equipes que não entraram) é conferido: cruzamento vira conflito, nunca silêncio.
 */
import type { Configuracao, Equipe, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import type { DistanciaFn } from "@/lib/routing/distance";
import type { ClimaFn } from "./contexto";
import { programar } from "./index";
import { detectarConflitos, type ConflitoCruzamento } from "./semCruzamento";
import { raioEfetivoKm } from "@/lib/domain/types";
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
  /** Quantas equipes atendem a região (K). Ausente/0 = todas as usáveis. */
  numEquipes?: number | undefined;
}

export interface ResultadoRegiao {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  /** Equipamentos da região que estavam livres e foram distribuídos agora. */
  distribuidas: string[];
  /** Equipamentos da região que já estavam em alguma rota (mantidos como estavam). */
  jaRoteirizadas: string[];
  equipesUsadas: Equipe[];
  /** Cruzamentos que restaram no plano (programação "com conflito"). */
  conflitos: ConflitoCruzamento[];
}

/** Equipes que podem atender a região (ativas; sem nenhuma ativa, todas). */
export function equipesDisponiveis(equipes: Equipe[]): Equipe[] {
  const ativas = equipes.filter((x) => x.ativa);
  return ativas.length ? ativas : equipes;
}

/**
 * As K equipes que atendem a seleção: as que alcançam mais notas dela (raio máximo) e,
 * no empate, as de base mais perto do centro da seleção.
 */
export function escolherEquipes(
  equipes: Equipe[],
  selecionadas: Parada[],
  k: number | undefined,
  cfg: Configuracao,
  dist: DistanciaFn,
): Equipe[] {
  if (!k || k >= equipes.length || !selecionadas.length) return equipes;
  const centro = {
    lat: selecionadas.reduce((s, p) => s + p.lat, 0) / selecionadas.length,
    lng: selecionadas.reduce((s, p) => s + p.lng, 0) / selecionadas.length,
  };
  const ordem = equipes
    .map((eq, i) => {
      const r = raioEfetivoKm(eq, cfg);
      const alcance = selecionadas.filter(
        (p) => r === undefined || dist(eq.base, p) <= r + 1e-9,
      ).length;
      return { eq, i, alcance, d: dist(eq.base, centro) };
    })
    .sort((a, b) => b.alcance - a.alcance || a.d - b.d || a.i - b.i)
    .slice(0, Math.max(1, k));
  // mantém a ordem original (cores/legenda)
  return ordem.sort((a, b) => a.i - b.i).map((x) => x.eq);
}

export function roteirizarRegiao(e: EntradaRegiao): ResultadoRegiao {
  const jaAtribuidas = new Set(Object.values(e.rotasAtuais).flat());
  const candidatas = e.selecionadas.filter((p) => !jaAtribuidas.has(p.id));
  const equipesUsadas = escolherEquipes(
    equipesDisponiveis(e.equipes),
    candidatas.length ? candidatas : e.selecionadas,
    e.numEquipes,
    e.cfg,
    e.dist,
  );
  const fixas: Record<string, Parada[]> = {};
  for (const eq of equipesUsadas)
    fixas[eq.id] = (e.rotasAtuais[eq.id] ?? [])
      .map((id) => e.paradasPorId.get(id))
      .filter((p): p is Parada => !!p);
  const r = programar({
    paradas: candidatas,
    equipes: equipesUsadas,
    fixas,
    cfg: { ...e.cfg, perfilId: "prioridade" },
    dist: e.dist,
    viagem: e.viagem,
    clima: e.clima,
    folgaViagem: e.folgaViagem,
    dataPlano: e.dataPlano,
  });
  const candidatasIds = new Set(candidatas.map((p) => p.id));
  // Confere o plano inteiro: as rotas novas e as que já existiam (de qualquer equipe).
  const plano: Rotas = { ...e.rotasAtuais, ...r.rotas };
  const { conflitos } = detectarConflitos({
    rotas: plano,
    equipes: e.equipes,
    paradas: e.paradasPorId,
    retornar: e.cfg.retornarBase,
  });
  return {
    conflitos,
    rotas: r.rotas,
    naoAtendidas: r.naoAtendidas.filter((n) => candidatasIds.has(n.idEquipamento)),
    distribuidas: candidatas.map((p) => p.id),
    jaRoteirizadas: e.selecionadas.filter((p) => jaAtribuidas.has(p.id)).map((p) => p.id),
    equipesUsadas,
  };
}

/** Proposta da roteirização de região, mostrada como prévia antes de entrar no roteiro. */
export interface PropostaRegiao {
  /** Rota proposta (completa: paradas que já estavam + novas) das equipes que receberam algo. */
  rotas: Rotas;
  /** Equipamentos da seleção que estavam livres (os que a prévia pode incluir). */
  novas: string[];
  naoAtendidas: NaoAtendida[];
  jaRoteirizadas: string[];
}

/** O que o planejador decidiu na prévia: ordem de cada equipe e quais novas entram. */
export interface EdicaoRegiao {
  ordem: Rotas;
  incluidas: ReadonlySet<string>;
}

/** Edição inicial: a ordem proposta, com todas as novas que couberam marcadas. */
export function edicaoInicial(p: PropostaRegiao): EdicaoRegiao {
  const novas = new Set(p.novas);
  const ordem: Rotas = {};
  const incluidas = new Set<string>();
  for (const [eq, ids] of Object.entries(p.rotas)) {
    if (!ids.some((id) => novas.has(id))) continue;
    ordem[eq] = [...ids];
    ids.filter((id) => novas.has(id)).forEach((id) => incluidas.add(id));
  }
  return { ordem, incluidas };
}

/**
 * Aplica a edição da prévia: cada equipe editada fica com a ordem escolhida, mantendo as
 * paradas que já estavam no roteiro e só as novas marcadas. Novas desmarcadas voltam a ficar
 * livres; as não atendidas que o planejador incluiu saem da lista de não atendidas.
 */
export function aplicarEdicaoRegiao(
  p: PropostaRegiao,
  e: EdicaoRegiao,
): { rotas: Rotas; naoAtendidas: NaoAtendida[]; incluidas: string[] } {
  const novas = new Set(p.novas);
  const rotas: Rotas = {};
  const incluidas: string[] = [];
  for (const [eq, ids] of Object.entries(e.ordem)) {
    rotas[eq] = ids.filter((id) => !novas.has(id) || e.incluidas.has(id));
    incluidas.push(...ids.filter((id) => novas.has(id) && e.incluidas.has(id)));
  }
  const entrou = new Set(incluidas);
  return {
    rotas,
    naoAtendidas: p.naoAtendidas.filter((n) => !entrou.has(n.idEquipamento)),
    incluidas,
  };
}
