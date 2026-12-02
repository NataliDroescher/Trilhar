/**
 * Modo "rota pelas ruas": as rotas são geradas pela mesma divisão em regiões (linha reta) e só
 * então a geometria das ruas é pedida ao provedor (ORS/OSRM). Aqui as polilinhas reais são
 * comparadas entre equipes:
 *
 * - CRUZAMENTO (as linhas se atravessam): proibido. O reparo tenta, nesta ordem:
 *   a) mover uma nota da fronteira (ponta da perna que cruza) para a equipe vizinha;
 *   b) reordenar as visitas da equipe afetada;
 *   c) deslocar a fronteira entre as duas regiões (pesos) e regerar só essas duas rotas.
 *   Cada tentativa pede de novo só os traçados das equipes que mudaram. Se nada resolver, a
 *   programação fica "com conflito", com o ponto exato do cruzamento.
 * - TRECHO COMPARTILHADO (as duas seguem pela mesma rua, ex.: a avenida de saída da base):
 *   permitido, mas listado no relatório.
 */
import type { Equipe, LatLng, Parada, Rotas } from "@/lib/domain/types";
import { compararPolilinhas, montarPolilinha } from "@/lib/geometria/polilinhas";
import { projecaoPara, type Projecao } from "@/lib/geometria/plano";
import { dividirEmTrechos } from "@/lib/travel/tracado";
import { criarRecurso, type Contexto, type Recurso } from "./contexto";
import { verificarCompatibilidade, verificarRota } from "./restricoes";
import { MAX_ITERACOES_REPARO_PADRAO } from "./semCruzamento";
import { simularRota } from "./simulacao";

export interface ConflitoRuas {
  equipes: [string, string];
  nomes: [string, string];
  /** Notas nas pontas das pernas que se cruzam. */
  visitas: string[];
  ponto: LatLng;
}

export interface TrechoCompartilhado {
  equipes: [string, string];
  nomes: [string, string];
  km: number;
  trechos: LatLng[][];
}

export interface AnaliseRuas {
  conflitos: ConflitoRuas[];
  compartilhados: TrechoCompartilhado[];
}

/** Traçado pelas ruas de uma equipe: um trecho por perna (base → 1ª parada, …). */
export interface TracadoRota {
  trechos: LatLng[][];
}

/** Pontos da rota (base → paradas → base, se retorna) — os mesmos pedidos ao provedor. */
export function pontosDaRota(equipe: Equipe, vs: LatLng[], retornar: boolean): LatLng[] {
  if (!vs.length) return [];
  return [
    equipe.base,
    ...vs.map((p) => ({ lat: p.lat, lng: p.lng })),
    ...(retornar ? [equipe.base] : []),
  ];
}

/** Notas nas pontas da perna k (nó k → nó k+1; nó 0 = base). */
function visitasDaPerna(ids: string[], k: number): string[] {
  return [ids[k - 1], ids[k]].filter((x): x is string => !!x);
}

/** Compara as polilinhas reais de todas as equipes, par a par. */
export function analisarRuas(opts: {
  tracados: ReadonlyMap<string, TracadoRota>;
  rotas: Rotas;
  equipes: Equipe[];
  proj?: Projecao;
}): AnaliseRuas {
  const com = opts.equipes.filter(
    (e) =>
      (opts.rotas[e.id]?.length ?? 0) > 0 && (opts.tracados.get(e.id)?.trechos.length ?? 0) > 0,
  );
  const proj =
    opts.proj ?? projecaoPara(com.flatMap((e) => opts.tracados.get(e.id)!.trechos.flat()));
  const linhas = new Map(
    com.map((e) => [e.id, montarPolilinha(opts.tracados.get(e.id)!.trechos, proj)]),
  );
  const conflitos: ConflitoRuas[] = [];
  const compartilhados: TrechoCompartilhado[] = [];
  for (let i = 0; i < com.length; i++)
    for (let j = i + 1; j < com.length; j++) {
      const a = com[i]!;
      const b = com[j]!;
      const r = compararPolilinhas(linhas.get(a.id)!, linhas.get(b.id)!);
      for (const c of r.cruzamentos)
        conflitos.push({
          equipes: [a.id, b.id],
          nomes: [a.nome, b.nome],
          visitas: [
            ...visitasDaPerna(opts.rotas[a.id] ?? [], c.pernaA),
            ...visitasDaPerna(opts.rotas[b.id] ?? [], c.pernaB),
          ],
          ponto: c.ponto,
        });
      if (r.compartilhadoKm > 0.01)
        compartilhados.push({
          equipes: [a.id, b.id],
          nomes: [a.nome, b.nome],
          km: r.compartilhadoKm,
          trechos: r.trechosCompartilhados,
        });
    }
  return { conflitos, compartilhados };
}

export interface ResultadoReparoRuas extends AnaliseRuas {
  rotas: Rotas;
  /** O que foi tentado, em ordem (para o relatório). */
  tentativas: string[];
  /** Equipes sem traçado pelas ruas (falha do provedor): não foram conferidas. */
  semTracado: string[];
}

export async function repararCruzamentosRuas(opts: {
  rotas: Rotas;
  equipes: Equipe[];
  paradas: ReadonlyMap<string, Parada>;
  travadas: ReadonlySet<string>;
  ctx: Contexto;
  /** Traçado da sequência de pontos (com cache). null = provedor falhou. */
  obterTracado: (pontos: LatLng[]) => Promise<LatLng[] | null>;
  /**
   * Regera só as rotas das equipes indicadas, com a fronteira entre elas deslocada
   * (`ajustePesos`, km² somados ao peso de cada equipe no diagrama de potência).
   */
  reprogramar?:
    | ((
        equipes: Equipe[],
        visitas: Parada[],
        fixas: Record<string, Parada[]>,
        ajustePesos: Record<string, number>,
      ) => Rotas)
    | undefined;
}): Promise<ResultadoReparoRuas> {
  const { ctx, travadas } = opts;
  const retornar = ctx.cfg.retornarBase;
  const maxTentativas = Math.max(0, ctx.cfg.maxIteracoesReparo ?? MAX_ITERACOES_REPARO_PADRAO);
  const ctxLivre: Contexto = { ...ctx, regiao: undefined };
  const recursos = new Map<string, Recurso>(
    opts.equipes.map((e) => [e.id, criarRecurso(e, ctx.cfg)]),
  );
  const porId = new Map(opts.equipes.map((e) => [e.id, e]));
  let rotas: Rotas = {};
  for (const e of opts.equipes) rotas[e.id] = [...(opts.rotas[e.id] ?? [])];
  const paradasDe = (ids: string[]) =>
    ids.map((id) => opts.paradas.get(id)).filter((p): p is Parada => !!p);

  const tracados = new Map<string, TracadoRota>();
  const semTracado = new Set<string>();
  const atualizarTracado = async (eq: string) => {
    const e = porId.get(eq)!;
    const pontos = pontosDaRota(e, paradasDe(rotas[eq] ?? []), retornar);
    if (pontos.length < 2) {
      tracados.delete(eq);
      semTracado.delete(eq);
      return;
    }
    const g = await opts.obterTracado(pontos);
    if (!g) {
      tracados.delete(eq);
      semTracado.add(eq);
      return;
    }
    semTracado.delete(eq);
    tracados.set(eq, { trechos: dividirEmTrechos(g, pontos) });
  };
  for (const e of opts.equipes) await atualizarTracado(e.id);
  const analisar = () => analisarRuas({ tracados, rotas, equipes: opts.equipes });

  const violacoes = (eq: string, vs: Parada[]) => {
    const r = recursos.get(eq)!;
    let n = 0;
    for (const v of vs)
      if (!travadas.has(v.id)) n += verificarCompatibilidade(v, r, ctxLivre).length;
    return n + verificarRota(simularRota(r, vs, ctxLivre), ctxLivre).length;
  };
  const viavel = (eq: string, ids: string[]) => {
    const vs = paradasDe(ids);
    if (
      ctx.cfg.ordemEstritaPrioridade &&
      vs.some((v, i) => i > 0 && v.prioridade < vs[i - 1]!.prioridade)
    )
      return false;
    return violacoes(eq, vs) <= violacoes(eq, paradasDe(rotas[eq] ?? []));
  };
  const km = (eq: string, ids: string[]) => {
    const pts = pontosDaRota(porId.get(eq)!, paradasDe(ids), retornar);
    let t = 0;
    for (let i = 0; i < pts.length - 1; i++) t += ctx.dist(pts[i]!, pts[i + 1]!);
    return t;
  };

  const tentativas: string[] = [];
  let analise = analisar();
  const ignorar = new Set<string>();
  const chave = (c: ConflitoRuas) => `${c.equipes.join("|")}:${c.visitas.join(",")}`;
  let gastas = 0;

  /** Aplica a mudança, retraça só as equipes alteradas e mantém se diminuiu os cruzamentos. */
  const experimentar = async (novas: Rotas, descricao: string): Promise<boolean> => {
    if (gastas >= maxTentativas) return false;
    gastas++;
    const antes = rotas;
    const antesTracados = new Map(tracados);
    const antesSem = new Set(semTracado);
    rotas = { ...rotas, ...novas };
    for (const eq of Object.keys(novas)) await atualizarTracado(eq);
    const nova = analisar();
    if (nova.conflitos.length < analise.conflitos.length) {
      analise = nova;
      tentativas.push(`${descricao}: resolvido`);
      return true;
    }
    rotas = antes;
    tracados.clear();
    antesTracados.forEach((v, k) => tracados.set(k, v));
    semTracado.clear();
    antesSem.forEach((x) => semTracado.add(x));
    tentativas.push(`${descricao}: não resolveu`);
    return false;
  };

  while (gastas < maxTentativas) {
    const c = analise.conflitos.find((x) => !ignorar.has(chave(x)));
    if (!c) break;
    const [ea, eb] = c.equipes;
    const nomeDe = (eq: string) => porId.get(eq)?.nome ?? eq;
    let resolvido = false;

    // a) nota da fronteira (ponta da perna que cruza) vai para a equipe vizinha
    for (const id of c.visitas) {
      if (resolvido || travadas.has(id)) continue;
      const de = (rotas[ea] ?? []).includes(id) ? ea : eb;
      const para = de === ea ? eb : ea;
      const sem = (rotas[de] ?? []).filter((x) => x !== id);
      const destino = rotas[para] ?? [];
      let melhor: string[] | null = null;
      let melhorKm = Infinity;
      for (let pos = 0; pos <= destino.length; pos++) {
        const cand = [...destino.slice(0, pos), id, ...destino.slice(pos)];
        const k = km(para, cand);
        if (k < melhorKm && viavel(para, cand)) {
          melhor = cand;
          melhorKm = k;
        }
      }
      if (melhor && viavel(de, sem))
        resolvido = await experimentar(
          { [de]: sem, [para]: melhor },
          `Nota ${id} passou de ${nomeDe(de)} para ${nomeDe(para)}`,
        );
    }

    // b) reordena as visitas da equipe afetada (2-opt em torno da perna que cruza)
    for (const eq of [ea, eb]) {
      if (resolvido) break;
      const ids = rotas[eq] ?? [];
      const cands: { ids: string[]; km: number }[] = [];
      for (let i = 0; i < ids.length - 1; i++)
        for (let j = i + 1; j < ids.length; j++) {
          if (!c.visitas.some((v) => ids.slice(i, j + 1).includes(v))) continue;
          const nova = [...ids.slice(0, i), ...ids.slice(i, j + 1).reverse(), ...ids.slice(j + 1)];
          if (viavel(eq, nova)) cands.push({ ids: nova, km: km(eq, nova) });
        }
      cands.sort((x, y) => x.km - y.km);
      for (const cand of cands.slice(0, 2)) {
        if (resolvido) break;
        resolvido = await experimentar(
          { [eq]: cand.ids },
          `Nova ordem de visitas de ${nomeDe(eq)}`,
        );
      }
    }

    // c) desloca a fronteira entre as duas regiões e regera só as duas rotas
    if (!resolvido && opts.reprogramar) {
      const A = porId.get(ea)!;
      const B = porId.get(eb)!;
      const visitas = paradasDe([...(rotas[ea] ?? []), ...(rotas[eb] ?? [])]).filter(
        (v) => !travadas.has(v.id),
      );
      const fixas = {
        [ea]: paradasDe(rotas[ea] ?? []).filter((v) => travadas.has(v.id)),
        [eb]: paradasDe(rotas[eb] ?? []).filter((v) => travadas.has(v.id)),
      };
      const d2 = (ctx.dist(A.base, B.base) / Math.max(1, ctx.cfg.fatorCorrecao || 1)) ** 2;
      for (const f of [0.15, -0.15, 0.3, -0.3]) {
        if (resolvido) break;
        const novas = opts.reprogramar([A, B], visitas, fixas, { [ea]: f * d2, [eb]: -f * d2 });
        const r: Rotas = { [ea]: novas[ea] ?? [], [eb]: novas[eb] ?? [] };
        // não pode deixar de atender nota que estava atendida
        const antes = (rotas[ea]?.length ?? 0) + (rotas[eb]?.length ?? 0);
        if (r[ea]!.length + r[eb]!.length < antes) continue;
        resolvido = await experimentar(
          r,
          `Fronteira entre ${A.nome} e ${B.nome} deslocada (${f > 0 ? "para" : "contra"} ${B.nome})`,
        );
      }
    }
    if (!resolvido) ignorar.add(chave(c));
  }

  return {
    rotas,
    conflitos: analise.conflitos,
    compartilhados: analise.compartilhados,
    tentativas,
    semTracado: [...semTracado],
  };
}
