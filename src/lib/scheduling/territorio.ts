/**
 * Exclusividade de cidade/bairro no dia (regra da operação, sem exceção):
 *
 * - duas equipes nunca atendem a mesma cidade no mesmo dia;
 * - nas cidades marcadas em `cfg.cidadesPorBairro` (ex.: Porto Alegre, Caxias do Sul) a
 *   exclusividade é por bairro: equipes diferentes podem dividir a cidade, nunca o bairro;
 * - sair da mesma base e passar pela mesma avenida a caminho é permitido: só conta o lugar
 *   onde a nota é ATENDIDA;
 * - se não der para respeitar, a nota fica sem atender (nunca "atende com aviso");
 * - equipe que ficar sem nenhuma nota por causa da regra gera aviso.
 *
 * As equipes não têm cidade fixa: o dono de cada cidade/bairro é decidido a cada programação.
 *
 * Como funciona no motor:
 * 1. `donosPorTerritorio` escolhe, para cada cidade/bairro, a equipe cuja região (regioes.ts)
 *    já concentra mais carga ali (P1 pesa mais), respeitando donos já reservados no dia
 *    (replanejamento) e visitas travadas. Todas as notas daquela cidade/bairro passam para a
 *    região dessa equipe — o solver só deixa cada nota ir para a equipe da sua região.
 * 2. `aplicarExclusividade` confere o resultado final (o reparo de cruzamentos pode mover
 *    paradas entre equipes) e tira de rota o que violar, com o motivo.
 */
import type { Configuracao, Equipe, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import { normalizeKey } from "@/lib/excel/normalize";

/** Chave da cidade/bairro de atendimento da visita (null = localização desconhecida). */
export function territorioDaVisita(
  v: Pick<Parada, "cidade" | "bairro">,
  cfg: Pick<Configuracao, "cidadesPorBairro">,
): string | null {
  if (!v.cidade) return null;
  const cidade = `c:${v.cidade.codigo || normalizeKey(v.cidade.nome)}`;
  const marcadas = cfg.cidadesPorBairro ?? [];
  const porBairro = marcadas.some((m) => {
    const k = normalizeKey(m);
    return k === normalizeKey(v.cidade!.codigo) || k === normalizeKey(v.cidade!.nome);
  });
  if (!porBairro || !v.bairro) return cidade;
  return `${cidade}|b:${v.bairro.codigo || normalizeKey(v.bairro.nome)}`;
}

/** Nome legível da cidade/bairro da visita. */
export function nomeTerritorio(v: Pick<Parada, "cidade" | "bairro">, chave: string): string {
  if (!v.cidade) return "local desconhecido";
  return chave.includes("|b:") && v.bairro ? `${v.bairro.nome} (${v.cidade.nome})` : v.cidade.nome;
}

export function exclusividadeAtiva(cfg: Pick<Configuracao, "exclusividadeTerritorio">): boolean {
  return cfg.exclusividadeTerritorio !== false;
}

/** Peso de uma visita na escolha do dono: P1 vale muito mais que P5. */
function peso(v: Parada): number {
  const p = Math.max(1, Math.min(9, v.prioridadeEfetiva ?? v.prioridade ?? 5));
  return 10 ** (6 - Math.min(6, p)) + 1;
}

/**
 * Escolhe a equipe dona de cada cidade/bairro e devolve a nova região de cada visita livre.
 * - `regiao`: equipe da região convexa de cada visita livre (particionar);
 * - `fixas`: visitas já presas a uma equipe (travadas) — a equipe delas é dona do lugar;
 * - `reservados`: donos já definidos no dia (ex.: replanejamento depois de atendimentos).
 */
export function donosPorTerritorio(opts: {
  visitas: Parada[];
  regiao: ReadonlyMap<string, string>;
  fixas: Record<string, Parada[]>;
  equipes: Pick<Equipe, "id">[];
  cfg: Configuracao;
  reservados?: ReadonlyMap<string, string> | undefined;
}): { regiao: Map<string, string>; donos: Map<string, string>; bloqueadas: NaoAtendida[] } {
  const { cfg } = opts;
  const ativas = new Set(opts.equipes.map((e) => e.id));
  const donos = new Map<string, string>();
  for (const [t, eq] of opts.reservados ?? []) donos.set(t, eq);
  // Travadas: a equipe já está naquele lugar. Com duas equipes travadas no mesmo lugar, vale a
  // de maior peso (a outra vira violação em aplicarExclusividade, se não estiver travada).
  const pesoFixo = new Map<string, Map<string, number>>();
  for (const [eq, ps] of Object.entries(opts.fixas))
    for (const p of ps) {
      const t = territorioDaVisita(p, cfg);
      if (!t || donos.has(t)) continue;
      const m = pesoFixo.get(t) ?? new Map<string, number>();
      m.set(eq, (m.get(eq) ?? 0) + peso(p) * 1000);
      pesoFixo.set(t, m);
    }
  for (const [t, m] of pesoFixo) donos.set(t, maior(m));
  // Livres: dono = equipe da região com mais peso naquele lugar.
  const pesoLivre = new Map<string, Map<string, number>>();
  for (const v of opts.visitas) {
    const t = territorioDaVisita(v, cfg);
    const eq = opts.regiao.get(v.id);
    if (!t || eq === undefined || donos.has(t)) continue;
    const m = pesoLivre.get(t) ?? new Map<string, number>();
    m.set(eq, (m.get(eq) ?? 0) + peso(v));
    pesoLivre.set(t, m);
  }
  for (const [t, m] of pesoLivre) donos.set(t, maior(m));
  const regiao = new Map(opts.regiao);
  const bloqueadas: NaoAtendida[] = [];
  for (const v of opts.visitas) {
    const t = territorioDaVisita(v, cfg);
    const dono = t ? donos.get(t) : undefined;
    if (dono === undefined) continue;
    if (ativas.has(dono)) {
      if (regiao.has(v.id)) regiao.set(v.id, dono);
      continue;
    }
    // Dono reservado por equipe que não está nesta programação: ninguém mais pode entrar.
    regiao.delete(v.id);
    bloqueadas.push({
      idEquipamento: v.id,
      motivo: "Cidade/bairro de outra equipe",
      detalhes: [`${nomeTerritorio(v, t!)} já é atendida hoje por ${dono}`],
    });
  }
  return { regiao, donos, bloqueadas };
}

function maior(m: Map<string, number>): string {
  let melhor = "";
  let pm = -Infinity;
  for (const [eq, p] of [...m].sort((a, b) => a[0].localeCompare(b[0])))
    if (p > pm) {
      pm = p;
      melhor = eq;
    }
  return melhor;
}

export interface ConflitoTerritorio {
  territorio: string;
  nome: string;
  equipes: string[];
}

/**
 * Garante a exclusividade no resultado final: em cada cidade/bairro fica só a equipe dona
 * (reservada, travada ou de maior peso); as visitas livres das outras equipes saem da rota e
 * ficam sem atender. Duas equipes TRAVADAS no mesmo lugar (decisão manual) não são desfeitas:
 * voltam em `conflitos` para o planejador ver.
 */
export function aplicarExclusividade(opts: {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  paradas: ReadonlyMap<string, Parada>;
  travadas: ReadonlySet<string>;
  cfg: Configuracao;
  reservados?: ReadonlyMap<string, string> | undefined;
  nomes?: ReadonlyMap<string, string> | undefined;
}): { rotas: Rotas; naoAtendidas: NaoAtendida[]; conflitos: ConflitoTerritorio[] } {
  const { cfg } = opts;
  const pesos = new Map<string, Map<string, number>>();
  const exemplo = new Map<string, Parada>();
  for (const [eq, ids] of Object.entries(opts.rotas))
    for (const id of ids) {
      const p = opts.paradas.get(id);
      const t = p && territorioDaVisita(p, cfg);
      if (!p || !t) continue;
      exemplo.set(t, p);
      const m = pesos.get(t) ?? new Map<string, number>();
      m.set(eq, (m.get(eq) ?? 0) + peso(p) * (opts.travadas.has(id) ? 1000 : 1));
      pesos.set(t, m);
    }
  const donos = new Map<string, string>();
  for (const [t, m] of pesos) donos.set(t, opts.reservados?.get(t) ?? maior(m));
  const rotas: Rotas = {};
  const removidas: NaoAtendida[] = [];
  const travadasPorLugar = new Map<string, Set<string>>();
  for (const [eq, ids] of Object.entries(opts.rotas)) {
    rotas[eq] = [];
    for (const id of ids) {
      const p = opts.paradas.get(id);
      const t = p && territorioDaVisita(p, cfg);
      const dono = t ? donos.get(t) : undefined;
      if (!t || dono === undefined || dono === eq) {
        rotas[eq]!.push(id);
        continue;
      }
      if (opts.travadas.has(id)) {
        rotas[eq]!.push(id);
        const s = travadasPorLugar.get(t) ?? new Set([dono]);
        s.add(eq);
        travadasPorLugar.set(t, s);
        continue;
      }
      removidas.push({
        idEquipamento: id,
        motivo: "Cidade/bairro de outra equipe",
        detalhes: [
          `${nomeTerritorio(p!, t)} já é atendida hoje por ${opts.nomes?.get(dono) ?? dono}`,
        ],
      });
    }
  }
  const jaNao = new Set(removidas.map((r) => r.idEquipamento));
  return {
    rotas,
    naoAtendidas: [...opts.naoAtendidas.filter((n) => !jaNao.has(n.idEquipamento)), ...removidas],
    conflitos: [...travadasPorLugar].map(([t, eqs]) => ({
      territorio: t,
      nome: nomeTerritorio(exemplo.get(t)!, t),
      equipes: [...eqs],
    })),
  };
}

/**
 * Equipes ativas que ficaram sem nenhuma nota. Quando há notas sem atender por causa da
 * exclusividade, o aviso diz isso.
 */
export function equipesSemNota(
  rotas: Rotas,
  equipes: Pick<Equipe, "id" | "nome" | "ativa">[],
  naoAtendidas: NaoAtendida[],
): { equipeId: string; nome: string; mensagem: string }[] {
  const porExclusividade = naoAtendidas.filter(
    (n) => n.motivo === "Cidade/bairro de outra equipe",
  ).length;
  return equipes
    .filter((e) => e.ativa !== false && !(rotas[e.id]?.length ?? 0))
    .map((e) => ({
      equipeId: e.id,
      nome: e.nome,
      mensagem: porExclusividade
        ? `${e.nome} ficou sem nenhuma nota: as cidades/bairros próximos já estão com outras equipes (${porExclusividade} nota(s) sem atender pela exclusividade).`
        : `${e.nome} ficou sem nenhuma nota.`,
    }));
}

/** Donos de cidade/bairro a partir de visitas já atendidas no dia (replanejamento). */
export function reservasDoDia(
  feitas: Record<string, Parada[]>,
  cfg: Configuracao,
): Map<string, string> {
  const r = new Map<string, string>();
  for (const [eq, ps] of Object.entries(feitas))
    for (const p of ps) {
      const t = territorioDaVisita(p, cfg);
      if (t && !r.has(t)) r.set(t, eq);
    }
  return r;
}
