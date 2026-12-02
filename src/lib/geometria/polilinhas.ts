/**
 * Comparação de duas polilinhas reais (traçado pelas ruas) de equipes diferentes.
 *
 * Diferencia:
 * - CRUZAMENTO: uma linha passa de um lado para o outro da outra (proibido). Inclui o caso
 *   comum nas ruas em que as duas passam pelo mesmo cruzamento em direções diferentes — as
 *   linhas só "encostam" num vértice, mas uma atravessa a outra;
 * - TRECHO COMPARTILHADO: as linhas seguem juntas pela mesma rua e voltam a se separar do
 *   mesmo lado (permitido, mas destacado no relatório). Encostar e voltar também não é cruzar.
 *
 * Equivalente ao `crosses`/`overlaps` do shapely, mas olhando o lado de entrada e de saída
 * de cada contato, o que o shapely não faz.
 */
import type { LatLng } from "@/lib/domain/types";
import {
  contatoSegmentos,
  distPlano,
  distPontoSegmento,
  orientacao,
  pontoDeContato,
  type Ponto,
  type Projecao,
} from "./plano";

export interface VerticeLinha {
  p: Ponto;
  ll: LatLng;
  /** Perna da rota (0 = base → 1ª parada). */
  perna: number;
}

export interface CruzamentoLinhas {
  ponto: LatLng;
  pernaA: number;
  pernaB: number;
}

export interface ResultadoPolilinhas {
  cruzamentos: CruzamentoLinhas[];
  compartilhadoKm: number;
  /** Trechos em que as duas linhas seguem juntas. */
  trechosCompartilhados: LatLng[][];
}

/** Junta as pernas (trechos entre paradas) numa polilinha única, marcando a perna de cada vértice. */
export function montarPolilinha(trechos: LatLng[][], proj: Projecao): VerticeLinha[] {
  const r: VerticeLinha[] = [];
  trechos.forEach((t, perna) => {
    for (const ll of t) {
      const p = proj(ll);
      const ult = r[r.length - 1];
      if (ult && distPlano(ult.p, p) < 1e-6) continue;
      r.push({ p, ll, perna });
    }
  });
  return r;
}

interface Grade {
  celula: number;
  mapa: Map<string, number[]>;
}

function indexarSegmentos(L: VerticeLinha[], celula: number, folga: number): Grade {
  const mapa = new Map<string, number[]>();
  for (let i = 0; i < L.length - 1; i++) {
    const a = L[i]!.p;
    const b = L[i + 1]!.p;
    const x0 = Math.floor((Math.min(a.x, b.x) - folga) / celula);
    const x1 = Math.floor((Math.max(a.x, b.x) + folga) / celula);
    const y0 = Math.floor((Math.min(a.y, b.y) - folga) / celula);
    const y1 = Math.floor((Math.max(a.y, b.y) + folga) / celula);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const k = `${x},${y}`;
        const l = mapa.get(k);
        if (l) l.push(i);
        else mapa.set(k, [i]);
      }
  }
  return { celula, mapa };
}

function candidatos(g: Grade, a: Ponto, b: Ponto = a): Set<number> {
  const s = new Set<number>();
  const x0 = Math.floor(Math.min(a.x, b.x) / g.celula);
  const x1 = Math.floor(Math.max(a.x, b.x) / g.celula);
  const y0 = Math.floor(Math.min(a.y, b.y) / g.celula);
  const y1 = Math.floor(Math.max(a.y, b.y) / g.celula);
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) for (const i of g.mapa.get(`${x},${y}`) ?? []) s.add(i);
  return s;
}

function caixa(L: VerticeLinha[]) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const v of L) {
    x0 = Math.min(x0, v.p.x);
    y0 = Math.min(y0, v.p.y);
    x1 = Math.max(x1, v.p.x);
    y1 = Math.max(y1, v.p.y);
  }
  return { x0, y0, x1, y1 };
}

/**
 * Compara A com B. `tol` (km) é a distância abaixo da qual um ponto de A está "sobre" B
 * (padrão 3 m: o mesmo eixo de rua devolvido pelo provedor).
 */
export function compararPolilinhas(
  A0: VerticeLinha[],
  B: VerticeLinha[],
  tol = 0.003,
): ResultadoPolilinhas {
  const vazio: ResultadoPolilinhas = {
    cruzamentos: [],
    compartilhadoKm: 0,
    trechosCompartilhados: [],
  };
  if (A0.length < 2 || B.length < 2) return vazio;
  const ca = caixa(A0);
  const cb = caixa(B);
  if (ca.x1 < cb.x0 - tol || cb.x1 < ca.x0 - tol || ca.y1 < cb.y0 - tol || cb.y1 < ca.y0 - tol)
    return vazio;

  const celula = 0.25;
  const gradeB = indexarSegmentos(B, celula, tol);

  /** Segmento de B mais próximo do ponto (dentro de tol). */
  const pertoDeB = (q: Ponto): { j: number; d: number } | null => {
    let melhor: { j: number; d: number } | null = null;
    for (const j of candidatos(gradeB, q)) {
      const d = distPontoSegmento(q, B[j]!.p, B[j + 1]!.p);
      if (d <= tol && (!melhor || d < melhor.d)) melhor = { j, d };
    }
    return melhor;
  };

  // 1. Densifica A com os vértices de B que caem no meio de um segmento de A (B "dobra" sobre A).
  const gradeVertB = new Map<string, number[]>();
  B.forEach((v, i) => {
    const k = `${Math.floor(v.p.x / celula)},${Math.floor(v.p.y / celula)}`;
    const l = gradeVertB.get(k);
    if (l) l.push(i);
    else gradeVertB.set(k, [i]);
  });
  const A: VerticeLinha[] = [];
  for (let i = 0; i < A0.length; i++) {
    const a = A0[i]!;
    A.push(a);
    const b = A0[i + 1];
    if (!b) break;
    const ins: { t: number; v: VerticeLinha }[] = [];
    const x0 = Math.floor((Math.min(a.p.x, b.p.x) - tol) / celula);
    const x1 = Math.floor((Math.max(a.p.x, b.p.x) + tol) / celula);
    const y0 = Math.floor((Math.min(a.p.y, b.p.y) - tol) / celula);
    const y1 = Math.floor((Math.max(a.p.y, b.p.y) + tol) / celula);
    const l2 = (b.p.x - a.p.x) ** 2 + (b.p.y - a.p.y) ** 2;
    if (l2 < 1e-12) continue;
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (const j of gradeVertB.get(`${x},${y}`) ?? []) {
          const q = B[j]!.p;
          if (distPontoSegmento(q, a.p, b.p) > tol) continue;
          const t = ((q.x - a.p.x) * (b.p.x - a.p.x) + (q.y - a.p.y) * (b.p.y - a.p.y)) / l2;
          if (t * Math.sqrt(l2) <= tol || (1 - t) * Math.sqrt(l2) <= tol) continue;
          ins.push({ t, v: { p: q, ll: B[j]!.ll, perna: a.perna } });
        }
    ins.sort((x, y) => x.t - y.t).forEach((x) => A.push(x.v));
  }

  const cruzamentos: CruzamentoLinhas[] = [];
  const registrar = (ll: LatLng, pernaA: number, pernaB: number) => {
    // contatos a menos de ~10 m são o mesmo cruzamento
    if (
      cruzamentos.some(
        (c) => Math.abs(c.ponto.lat - ll.lat) < 1e-4 && Math.abs(c.ponto.lng - ll.lng) < 1e-4,
      )
    )
      return;
    cruzamentos.push({ ponto: ll, pernaA, pernaB });
  };

  // 2. Cruzamentos "limpos": os segmentos se atravessam longe de qualquer vértice.
  for (let i = 0; i < A.length - 1; i++) {
    const a = A[i]!;
    const b = A[i + 1]!;
    for (const j of candidatos(gradeB, a.p, b.p)) {
      const c = B[j]!;
      const d = B[j + 1]!;
      if (contatoSegmentos(a.p, b.p, c.p, d.p) !== "cruzamento") continue;
      if (
        distPontoSegmento(a.p, c.p, d.p) <= tol ||
        distPontoSegmento(b.p, c.p, d.p) <= tol ||
        distPontoSegmento(c.p, a.p, b.p) <= tol ||
        distPontoSegmento(d.p, a.p, b.p) <= tol
      )
        continue; // contato rente a um vértice: tratado no passo 3
      const x = pontoDeContato(a.p, b.p, c.p, d.p);
      const t = distPlano(a.p, x) / Math.max(1e-9, distPlano(a.p, b.p));
      registrar(
        { lat: a.ll.lat + t * (b.ll.lat - a.ll.lat), lng: a.ll.lng + t * (b.ll.lng - a.ll.lng) },
        a.perna,
        c.perna,
      );
    }
  }

  // 3. Contatos (A passa por cima de B): compara o lado de entrada com o de saída.
  const sobre = A.map((v) => pertoDeB(v.p));
  /** Lado (+1 esquerda, −1 direita, 0 indefinido) do ponto x em relação a B perto do segmento j. */
  const lado = (x: Ponto, q: Ponto, j: number): number => {
    const c = B[j]!.p;
    const d = B[j + 1]!.p;
    const lenCD = distPlano(c, d);
    const tq = lenCD > 0 ? distPlano(c, q) / lenCD : 0;
    // perto de um vértice interno de B: teste da cunha formada pelos dois segmentos
    let k = -1;
    if (tq * lenCD <= tol && j > 0) k = j;
    else if ((1 - tq) * lenCD <= tol && j + 2 < B.length) k = j + 1;
    if (k > 0) {
      const ant = B[k - 1]!.p;
      const v = B[k]!.p;
      const prox = B[k + 1]!.p;
      const l1 = orientacao(ant, v, x);
      const l2 = orientacao(v, prox, x);
      if (l1 === 0 && l2 === 0) return 0;
      const esquerda = orientacao(ant, v, prox) >= 0 ? l1 > 0 && l2 > 0 : l1 > 0 || l2 > 0;
      return esquerda ? 1 : -1;
    }
    return orientacao(c, d, x);
  };
  let compartilhadoKm = 0;
  const trechosCompartilhados: LatLng[][] = [];
  for (let s = 0; s < A.length; s++) {
    if (!sobre[s]) continue;
    let e = s;
    while (e + 1 < A.length && sobre[e + 1]) e++;
    // trecho compartilhado: segmentos de A cujo meio também está sobre B
    let km = 0;
    for (let k = s; k < e; k++) {
      const m = { x: (A[k]!.p.x + A[k + 1]!.p.x) / 2, y: (A[k]!.p.y + A[k + 1]!.p.y) / 2 };
      if (pertoDeB(m)) km += distPlano(A[k]!.p, A[k + 1]!.p);
    }
    if (km > 0) {
      compartilhadoKm += km;
      trechosCompartilhados.push(A.slice(s, e + 1).map((v) => v.ll));
    }
    if (s > 0 && e < A.length - 1) {
      const antes = lado(A[s - 1]!.p, A[s]!.p, sobre[s]!.j);
      const depois = lado(A[e + 1]!.p, A[e]!.p, sobre[e]!.j);
      if (antes * depois < 0) {
        const meio = A[Math.floor((s + e) / 2)]!;
        registrar(meio.ll, meio.perna, B[sobre[s]!.j]!.perna);
      }
    }
    s = e;
  }
  return { cruzamentos, compartilhadoKm, trechosCompartilhados };
}
