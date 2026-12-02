/**
 * Validação final obrigatória (modo linha reta): rotas de equipes diferentes não podem se
 * cruzar nem se encostar no mapa. A divisão em regiões convexas (regioes.ts) já garante isso
 * na grande maioria dos casos; esta etapa confere e repara o que sobrar (visitas travadas,
 * setores com mais de 180°, empates na fronteira…).
 *
 * 1. Auto-cruzamento (a rota cruza a si mesma): 2-opt — inverte o trecho entre os dois
 *    pontos. Só é aceito se não criar violação de restrição dura nem quebrar a ordem estrita.
 * 2. Entre equipes, em cada contato:
 *    a) 2-opt*: troca as "caudas" das duas rotas a partir dos trechos que se cruzam (desfaz o
 *       cruzamento e reduz a distância total);
 *    b) se não der, move uma parada das pontas do contato para a outra equipe ou para outra
 *       posição da própria rota.
 *    O reparo só é aceito se diminuir o número de contatos e respeitar as restrições duras.
 *    Repete até zerar ou até `cfg.maxIteracoesReparo`.
 * 3. Reencaixe: a nota que ficou sem equipe (ex.: a equipe da região não tem a habilidade ou
 *    não tem jornada) entra em outra equipe compatível — só se não violar nenhum limite e não
 *    criar contato com outra rota nem auto-cruzamento.
 * 4. O que ainda sobrar NÃO é escondido: volta em `conflitos`, com as equipes, as notas e o
 *    ponto do cruzamento — a programação é marcada como "com conflito".
 *
 * Encostar só no ponto da base comum (equipes que saem da mesma base) não conta.
 */
import type { Equipe, LatLng, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import {
  contatoEntreTrechos,
  contatoSegmentos,
  mesmoPonto,
  pontoDeContato,
  projecaoPara,
  type Ponto,
  type Projecao,
  type TipoContato,
} from "@/lib/geometria/plano";
import { criarRecurso, type Contexto, type Recurso } from "./contexto";
import { verificarCompatibilidade, verificarRota } from "./restricoes";
import { simularRota } from "./simulacao";

export const MAX_ITERACOES_REPARO_PADRAO = 50;

export interface ConflitoCruzamento {
  equipes: [string, string];
  nomes: [string, string];
  /** Notas (visitas) nas pontas dos trechos que se cruzam. */
  visitas: string[];
  /** Onde as rotas se cruzam no mapa. */
  ponto: LatLng;
  tipo: Exclude<TipoContato, "nenhum">;
}

export interface AutoCruzamento {
  equipe: string;
  visitas: string[];
  ponto: LatLng;
}

export interface ResultadoValidacao {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  conflitos: ConflitoCruzamento[];
  /** Rotas que ainda cruzam a si mesmas (ex.: janela de horário obriga a ordem). */
  autoCruzamentos: AutoCruzamento[];
  /** Reparos aplicados (2-opt, 2-opt*, mudança de parada). */
  reparos: number;
}

interface No {
  p: Ponto;
  ll: LatLng;
  id: string | null;
}

interface Segmento {
  equipe: string;
  /** Trecho k liga o nó k ao nó k+1 (nó 0 = base). */
  k: number;
  a: Ponto;
  b: Ponto;
  llA: LatLng;
  llB: LatLng;
  idA: string | null;
  idB: string | null;
}

interface Contato {
  s: Segmento;
  t: Segmento;
  tipo: Exclude<TipoContato, "nenhum">;
}

/** Trechos em linha reta da rota: base → paradas (→ base, se retorna). */
function montarSegmentos(
  equipe: string,
  base: { p: Ponto; ll: LatLng },
  vs: Parada[],
  proj: Projecao,
  retornar: boolean,
): Segmento[] {
  if (!vs.length) return [];
  const b: No = { ...base, id: null };
  const nos: No[] = [
    b,
    ...vs.map((v) => ({ p: proj(v), ll: { lat: v.lat, lng: v.lng }, id: v.id })),
    ...(retornar ? [b] : []),
  ];
  const segs: Segmento[] = [];
  for (let k = 0; k < nos.length - 1; k++)
    segs.push({
      equipe,
      k,
      a: nos[k]!.p,
      b: nos[k + 1]!.p,
      llA: nos[k]!.ll,
      llB: nos[k + 1]!.ll,
      idA: nos[k]!.id,
      idB: nos[k + 1]!.id,
    });
  return segs;
}

function caixa(segs: Segmento[]) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const s of segs) {
    x0 = Math.min(x0, s.a.x, s.b.x);
    x1 = Math.max(x1, s.a.x, s.b.x);
    y0 = Math.min(y0, s.a.y, s.b.y);
    y1 = Math.max(y1, s.a.y, s.b.y);
  }
  return { x0, y0, x1, y1 };
}

/** Contatos entre as rotas de duas equipes (encostar só na base comum não conta). */
function contatosEntre(sa: Segmento[], sb: Segmento[], ba: Ponto, bb: Ponto): Contato[] {
  if (!sa.length || !sb.length) return [];
  const ca = caixa(sa);
  const cb = caixa(sb);
  if (ca.x1 < cb.x0 - 1e-5 || cb.x1 < ca.x0 - 1e-5 || ca.y1 < cb.y0 - 1e-5 || cb.y1 < ca.y0 - 1e-5)
    return [];
  const comum = mesmoPonto(ba, bb) ? ba : null;
  const r: Contato[] = [];
  for (const s of sa)
    for (const t of sb) {
      const tipo = contatoEntreTrechos(s, t, comum);
      if (tipo !== "nenhum") r.push({ s, t, tipo });
    }
  return r;
}

/**
 * Pares de trechos não vizinhos da mesma rota que se atravessam. Passar de novo pelo mesmo
 * caminho (ex.: ir e voltar pela mesma reta até a base) não é cruzar.
 */
function autoContatosDe(segs: Segmento[], retornar: boolean): [Segmento, Segmento][] {
  const r: [Segmento, Segmento][] = [];
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 2; j < segs.length; j++) {
      if (retornar && i === 0 && j === segs.length - 1) continue; // fecham na base
      const s = segs[i]!;
      const t = segs[j]!;
      if (mesmoPonto(s.a, s.b) || mesmoPonto(t.a, t.b)) continue;
      const c = contatoSegmentos(s.a, s.b, t.a, t.b);
      if (c === "cruzamento") r.push([s, t]);
    }
  return r;
}

function paraConflito(c: Contato, nomes: ReadonlyMap<string, string>): ConflitoCruzamento {
  const p = pontoDeContato(c.s.a, c.s.b, c.t.a, c.t.b);
  // volta para lat/lng interpolando ao longo do trecho s
  const len = Math.hypot(c.s.b.x - c.s.a.x, c.s.b.y - c.s.a.y);
  const t = len > 1e-9 ? Math.min(1, Math.hypot(p.x - c.s.a.x, p.y - c.s.a.y) / len) : 0;
  return {
    equipes: [c.s.equipe, c.t.equipe],
    nomes: [nomes.get(c.s.equipe) ?? c.s.equipe, nomes.get(c.t.equipe) ?? c.t.equipe],
    visitas: [c.s.idA, c.s.idB, c.t.idA, c.t.idB].filter(
      (id, i, l): id is string => !!id && l.indexOf(id) === i,
    ),
    ponto: {
      lat: c.s.llA.lat + t * (c.s.llB.lat - c.s.llA.lat),
      lng: c.s.llA.lng + t * (c.s.llB.lng - c.s.llA.lng),
    },
    tipo: c.tipo,
  };
}

/**
 * Só detecta (não repara): contatos entre rotas de equipes diferentes e auto-cruzamentos,
 * em linha reta. Usado no mapa (rotas editadas à mão) e na roteirização de região.
 */
export function detectarConflitos(opts: {
  rotas: Rotas;
  equipes: Equipe[];
  paradas: ReadonlyMap<string, Parada>;
  retornar: boolean;
}): { conflitos: ConflitoCruzamento[]; autoCruzamentos: AutoCruzamento[] } {
  const rotas = new Map<string, Parada[]>();
  for (const e of opts.equipes) {
    const vs = (opts.rotas[e.id] ?? [])
      .map((id) => opts.paradas.get(id))
      .filter((p): p is Parada => !!p);
    if (vs.length) rotas.set(e.id, vs);
  }
  const equipes = opts.equipes.filter((e) => rotas.has(e.id));
  const proj = projecaoPara([...equipes.map((e) => e.base), ...[...rotas.values()].flat()]);
  const nomes = new Map(equipes.map((e) => [e.id, e.nome]));
  const bases = new Map(equipes.map((e) => [e.id, proj(e.base)]));
  const segs = new Map(
    equipes.map((e) => [
      e.id,
      montarSegmentos(
        e.id,
        { p: bases.get(e.id)!, ll: e.base },
        rotas.get(e.id)!,
        proj,
        opts.retornar,
      ),
    ]),
  );
  const conflitos: ConflitoCruzamento[] = [];
  for (let i = 0; i < equipes.length; i++)
    for (let j = i + 1; j < equipes.length; j++) {
      const a = equipes[i]!.id;
      const b = equipes[j]!.id;
      for (const c of contatosEntre(segs.get(a)!, segs.get(b)!, bases.get(a)!, bases.get(b)!))
        conflitos.push(paraConflito(c, nomes));
    }
  const autoCruzamentos = equipes.flatMap((e) =>
    autoContatosDe(segs.get(e.id)!, opts.retornar).map(([s, t]) => ({
      equipe: e.id,
      visitas: [s.idA, s.idB, t.idA, t.idB].filter((id): id is string => !!id),
      ponto: s.llB,
    })),
  );
  return { conflitos, autoCruzamentos };
}

export function validarSemCruzamento(opts: {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  equipes: Equipe[];
  paradas: ReadonlyMap<string, Parada>;
  travadas: ReadonlySet<string>;
  ctx: Contexto;
}): ResultadoValidacao {
  const { ctx, travadas } = opts;
  const retornar = ctx.cfg.retornarBase;
  const estrita = !!ctx.cfg.ordemEstritaPrioridade;
  const maxIter = Math.max(0, ctx.cfg.maxIteracoesReparo ?? MAX_ITERACOES_REPARO_PADRAO);
  // Nos reparos a parada pode mudar de região: a restrição de região não vale aqui.
  const ctxLivre: Contexto = { ...ctx, regiao: undefined };
  const recursos = new Map<string, Recurso>(
    opts.equipes.map((e) => [e.id, criarRecurso(e, ctx.cfg)]),
  );
  const nomes = new Map(opts.equipes.map((e) => [e.id, e.nome]));
  const rotas = new Map<string, Parada[]>();
  for (const e of opts.equipes)
    rotas.set(
      e.id,
      (opts.rotas[e.id] ?? []).map((id) => opts.paradas.get(id)).filter((p): p is Parada => !!p),
    );
  const proj = projecaoPara([...opts.equipes.map((e) => e.base), ...[...rotas.values()].flat()]);
  const basePt = new Map(opts.equipes.map((e) => [e.id, proj(e.base)]));
  let reparos = 0;

  const segmentosDe = (eq: string, vs: Parada[] = rotas.get(eq) ?? []): Segmento[] => {
    const r = recursos.get(eq);
    if (!r) return [];
    return montarSegmentos(eq, { p: basePt.get(eq)!, ll: r.equipe.base }, vs, proj, retornar);
  };

  const equipesComRota = () => [...rotas.keys()].filter((eq) => (rotas.get(eq) ?? []).length);

  /** Todos os contatos entre equipes diferentes (com as rotas atuais ou trocando algumas). */
  const todosContatos = (trocas?: ReadonlyMap<string, Parada[]>, so?: ReadonlySet<string>) => {
    const ids = [...rotas.keys()];
    const segs = new Map(ids.map((eq) => [eq, segmentosDe(eq, trocas?.get(eq) ?? rotas.get(eq))]));
    const r: Contato[] = [];
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        if (so && !so.has(ids[i]!) && !so.has(ids[j]!)) continue;
        r.push(
          ...contatosEntre(
            segs.get(ids[i]!)!,
            segs.get(ids[j]!)!,
            basePt.get(ids[i]!)!,
            basePt.get(ids[j]!)!,
          ),
        );
      }
    return r;
  };

  const violacoes = (eq: string, vs: Parada[]) => {
    const r = recursos.get(eq)!;
    let n = 0;
    for (const v of vs)
      if (!travadas.has(v.id)) n += verificarCompatibilidade(v, r, ctxLivre).length;
    return n + verificarRota(simularRota(r, vs, ctxLivre), ctxLivre).length;
  };
  const respeitaEstrita = (vs: Parada[]) =>
    !estrita || vs.every((v, i) => i === 0 || v.prioridade >= vs[i - 1]!.prioridade);

  // ---- 1. Auto-cruzamentos: 2-opt ----
  const autoContatos = (eq: string) => autoContatosDe(segmentosDe(eq), retornar);
  const desembaracar = (eq: string) => {
    const ignorar = new Set<string>();
    for (let guarda = 0; guarda < 500; guarda++) {
      const par = autoContatos(eq).find(
        ([s, t]) => !ignorar.has(`${s.idA}>${s.idB}|${t.idA}>${t.idB}`),
      );
      if (!par) return;
      const [s, t] = par;
      const vs = rotas.get(eq)!;
      // inverte as paradas dos nós s.k+1 … t.k (índices s.k … t.k−1)
      const nova = [...vs.slice(0, s.k), ...vs.slice(s.k, t.k).reverse(), ...vs.slice(t.k)];
      if (respeitaEstrita(nova) && violacoes(eq, nova) <= violacoes(eq, vs)) {
        rotas.set(eq, nova);
        reparos++;
      } else ignorar.add(`${s.idA}>${s.idB}|${t.idA}>${t.idB}`);
    }
  };
  for (const eq of equipesComRota()) desembaracar(eq);

  // ---- 2. Contatos entre equipes: 2-opt* e mudança de parada ----
  /** Aplica as trocas se diminuírem os contatos e respeitarem as restrições duras. */
  const tentar = (trocas: Map<string, Parada[]>, contatosAntes: number): boolean => {
    for (const [eq, vs] of trocas) {
      if (!respeitaEstrita(vs)) return false;
      if (violacoes(eq, vs) > violacoes(eq, rotas.get(eq) ?? [])) return false;
    }
    const envolvidas = new Set(trocas.keys());
    const depois = todosContatos(trocas, envolvidas).length;
    if (depois >= contatosAntes) return false;
    for (const [eq, vs] of trocas) rotas.set(eq, vs);
    reparos++;
    return true;
  };

  const ignorar = new Set<string>();
  const chave = (c: Contato) =>
    `${c.s.equipe}:${c.s.idA}>${c.s.idB}|${c.t.equipe}:${c.t.idA}>${c.t.idB}`;
  for (let it = 0; it < maxIter; it++) {
    const contatos = todosContatos();
    const c = contatos.find((x) => !ignorar.has(chave(x)));
    if (!c) break;
    const ea = c.s.equipe;
    const eb = c.t.equipe;
    const A = rotas.get(ea)!;
    const B = rotas.get(eb)!;
    const antes = todosContatos(undefined, new Set([ea, eb])).length;

    // a) 2-opt*: A = cabeça de A + cauda de B; B = cabeça de B + cauda de A.
    const caudaA = A.slice(c.s.k);
    const caudaB = B.slice(c.t.k);
    if (![...caudaA, ...caudaB].some((v) => travadas.has(v.id))) {
      const novaA = [...A.slice(0, c.s.k), ...caudaB];
      const novaB = [...B.slice(0, c.t.k), ...caudaA];
      if (
        tentar(
          new Map([
            [ea, novaA],
            [eb, novaB],
          ]),
          antes,
        )
      )
        continue;
    }

    // b) Move uma parada das pontas do contato: para a outra equipe ou para outra posição.
    let feito = false;
    const pontas = [c.s.idA, c.s.idB, c.t.idA, c.t.idB].filter(
      (id, i, l): id is string => !!id && !travadas.has(id) && l.indexOf(id) === i,
    );
    for (const id of pontas) {
      if (feito) break;
      const de = c.s.idA === id || c.s.idB === id ? ea : eb;
      const outra = de === ea ? eb : ea;
      const v = rotas.get(de)!.find((x) => x.id === id)!;
      const sem = rotas.get(de)!.filter((x) => x.id !== id);
      for (const para of [outra, de]) {
        if (feito) break;
        const destino = para === de ? sem : rotas.get(para)!;
        // posições da mais curta para a mais longa (km extras em linha reta)
        const base = recursos.get(para)!.equipe.base;
        const extra = (pos: number) => {
          const ant: LatLng = pos === 0 ? base : destino[pos - 1]!;
          const prox: LatLng | null = pos < destino.length ? destino[pos]! : retornar ? base : null;
          return ctx.dist(ant, v) + (prox ? ctx.dist(v, prox) - ctx.dist(ant, prox) : 0);
        };
        const posicoes = Array.from({ length: destino.length + 1 }, (_, i) => i).sort(
          (x, y) => extra(x) - extra(y),
        );
        for (const pos of posicoes) {
          const cand = [...destino.slice(0, pos), v, ...destino.slice(pos)];
          const trocas = new Map<string, Parada[]>([[para, cand]]);
          if (para !== de) trocas.set(de, sem);
          if (tentar(trocas, antes)) {
            feito = true;
            break;
          }
        }
      }
    }
    if (!feito) ignorar.add(chave(c));
  }
  for (const eq of equipesComRota()) desembaracar(eq);

  // ---- 3. Reencaixe: nota que ficou sem equipe (habilidade, jornada da equipe da região…)
  // entra em outra equipe compatível, se couber sem violar nada e SEM criar contato com
  // outra rota nem auto-cruzamento. Qualquer equipe pode atender qualquer local.
  const naoAtendidas = [...opts.naoAtendidas];
  const contatosDaEquipe = (eq: string, vs: Parada[]) => {
    const meus = segmentosDe(eq, vs);
    let n = autoContatosDe(meus, retornar).length;
    for (const outra of rotas.keys())
      if (outra !== eq)
        n += contatosEntre(meus, segmentosDe(outra), basePt.get(eq)!, basePt.get(outra)!).length;
    return n;
  };
  const reencaixar = naoAtendidas
    .filter((n) => n.motivo !== "Fora do raio de todas as equipes")
    .map((n) => opts.paradas.get(n.idEquipamento))
    .filter((v): v is Parada => !!v && !v.dependeDe?.length)
    .sort((a, b) => a.prioridade - b.prioridade || b.notas.length - a.notas.length);
  for (const v of reencaixar) {
    const porBase = [...recursos.values()]
      .filter((r) => verificarCompatibilidade(v, r, ctxLivre).length === 0)
      .sort((a, b) => ctx.dist(a.equipe.base, v) - ctx.dist(b.equipe.base, v));
    let feito = false;
    for (const r of porBase) {
      if (feito) break;
      const vs = rotas.get(r.id) ?? [];
      const viol = violacoes(r.id, vs);
      const cont = contatosDaEquipe(r.id, vs);
      const base = r.equipe.base;
      const extra = (pos: number) => {
        const ant: LatLng = pos === 0 ? base : vs[pos - 1]!;
        const prox: LatLng | null = pos < vs.length ? vs[pos]! : retornar ? base : null;
        return ctx.dist(ant, v) + (prox ? ctx.dist(v, prox) - ctx.dist(ant, prox) : 0);
      };
      const posicoes = Array.from({ length: vs.length + 1 }, (_, i) => i).sort(
        (x, y) => extra(x) - extra(y),
      );
      for (const pos of posicoes) {
        const cand = [...vs.slice(0, pos), v, ...vs.slice(pos)];
        if (!respeitaEstrita(cand)) continue;
        if (violacoes(r.id, cand) > viol) continue;
        if (contatosDaEquipe(r.id, cand) > cont) continue;
        rotas.set(r.id, cand);
        reparos++;
        feito = true;
        const i = naoAtendidas.findIndex((n) => n.idEquipamento === v.id);
        if (i >= 0) naoAtendidas.splice(i, 1);
        break;
      }
    }
  }

  // ---- 4. O que sobrou é conflito (não é entregue em silêncio) ----
  const conflitos = todosContatos().map((c) => paraConflito(c, nomes));
  const autoCruzamentos: AutoCruzamento[] = equipesComRota().flatMap((eq) =>
    autoContatos(eq).map(([s, t]) => ({
      equipe: eq,
      visitas: [s.idA, s.idB, t.idA, t.idB].filter((id): id is string => !!id),
      ponto: s.llB,
    })),
  );

  const resultado: Rotas = {};
  for (const [eq, vs] of rotas) resultado[eq] = vs.map((v) => v.id);
  return { rotas: resultado, naoAtendidas, conflitos, autoCruzamentos, reparos };
}

/** Texto curto de um conflito, para avisos e relatório. */
export function descreverConflito(c: ConflitoCruzamento): string {
  const tipo =
    c.tipo === "cruzamento"
      ? "se cruzam"
      : c.tipo === "sobreposicao"
        ? "se sobrepõem"
        : "se encostam";
  return `${c.nomes[0]} × ${c.nomes[1]}: as rotas ${tipo} perto das notas ${c.visitas.join(", ")}`;
}
