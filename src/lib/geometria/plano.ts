/**
 * Geometria plana para garantir rotas sem cruzamento.
 *
 * Tudo é feito na projeção Web Mercator — a mesma do mapa (Leaflet) —, escalada para km na
 * latitude de referência. Assim, "duas linhas retas se cruzam aqui" significa exatamente
 * "as linhas se cruzam no mapa".
 */
import type { LatLng } from "@/lib/domain/types";

export interface Ponto {
  x: number;
  y: number;
}

const R_TERRA_KM = 6371.0088;
const RAD = Math.PI / 180;

export type Projecao = (p: LatLng) => Ponto;

/** Web Mercator em km, com escala correta na latitude `lat0`. */
export function criarProjecao(lat0: number): Projecao {
  const k = R_TERRA_KM * Math.cos(lat0 * RAD);
  return (p) => ({
    x: k * p.lng * RAD,
    y: k * Math.log(Math.tan(Math.PI / 4 + (p.lat * RAD) / 2)),
  });
}

/** Projeção centrada na latitude média dos pontos. */
export function projecaoPara(pontos: Iterable<LatLng>): Projecao {
  let s = 0;
  let n = 0;
  for (const p of pontos) {
    s += p.lat;
    n++;
  }
  return criarProjecao(n ? s / n : 0);
}

/** Tolerância de orientação (km²): abaixo disso os três pontos são considerados colineares. */
const EPS_AREA = 1e-12;
/** Pontos a menos de 1 cm são o mesmo ponto. */
const EPS_PONTO = 1e-5;

export function orientacao(p: Ponto, q: Ponto, r: Ponto): -1 | 0 | 1 {
  const v = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return Math.abs(v) < EPS_AREA ? 0 : v > 0 ? 1 : -1;
}

export const mesmoPonto = (p: Ponto, q: Ponto, eps = EPS_PONTO) =>
  Math.abs(p.x - q.x) <= eps && Math.abs(p.y - q.y) <= eps;

/** r (colinear com p–q) está dentro do retângulo do segmento p–q? */
function noSegmento(p: Ponto, q: Ponto, r: Ponto): boolean {
  return (
    Math.min(p.x, q.x) - EPS_PONTO <= r.x &&
    r.x <= Math.max(p.x, q.x) + EPS_PONTO &&
    Math.min(p.y, q.y) - EPS_PONTO <= r.y &&
    r.y <= Math.max(p.y, q.y) + EPS_PONTO
  );
}

export type TipoContato =
  /** Não têm ponto em comum. */
  | "nenhum"
  /** Atravessam um ao outro num ponto interno dos dois. */
  | "cruzamento"
  /** Encostam: a ponta de um está sobre o outro (ou as pontas coincidem). */
  | "toque"
  /** São colineares e se sobrepõem num trecho de comprimento > 0. */
  | "sobreposicao";

/**
 * Teste de orientação (produto vetorial) com tratamento de pontos colineares:
 * diz se e como os segmentos p1–p2 e q1–q2 se encontram.
 */
export function contatoSegmentos(p1: Ponto, p2: Ponto, q1: Ponto, q2: Ponto): TipoContato {
  // descarte rápido pelas caixas
  if (
    Math.max(p1.x, p2.x) < Math.min(q1.x, q2.x) - EPS_PONTO ||
    Math.max(q1.x, q2.x) < Math.min(p1.x, p2.x) - EPS_PONTO ||
    Math.max(p1.y, p2.y) < Math.min(q1.y, q2.y) - EPS_PONTO ||
    Math.max(q1.y, q2.y) < Math.min(p1.y, p2.y) - EPS_PONTO
  )
    return "nenhum";
  const o1 = orientacao(p1, p2, q1);
  const o2 = orientacao(p1, p2, q2);
  const o3 = orientacao(q1, q2, p1);
  const o4 = orientacao(q1, q2, p2);
  if (o1 * o2 < 0 && o3 * o4 < 0) return "cruzamento";
  const pDegenerado = mesmoPonto(p1, p2);
  const qDegenerado = mesmoPonto(q1, q2);
  if (o1 === 0 && o2 === 0 && o3 === 0 && o4 === 0 && !pDegenerado && !qDegenerado) {
    // colineares: projeta no eixo dominante e mede a sobreposição
    const eixoX = Math.abs(p2.x - p1.x) >= Math.abs(p2.y - p1.y);
    const v = (p: Ponto) => (eixoX ? p.x : p.y);
    const ini = Math.max(Math.min(v(p1), v(p2)), Math.min(v(q1), v(q2)));
    const fim = Math.min(Math.max(v(p1), v(p2)), Math.max(v(q1), v(q2)));
    if (fim - ini > EPS_PONTO) return "sobreposicao";
    if (fim - ini >= -EPS_PONTO) return "toque";
    return "nenhum";
  }
  if (
    (o1 === 0 && noSegmento(p1, p2, q1)) ||
    (o2 === 0 && noSegmento(p1, p2, q2)) ||
    (o3 === 0 && noSegmento(q1, q2, p1)) ||
    (o4 === 0 && noSegmento(q1, q2, p2))
  )
    return "toque";
  return "nenhum";
}

/**
 * Os segmentos p1–p2 e q1–q2 se cruzam ou se encostam? (qualquer ponto em comum).
 * Para rotas de equipes diferentes isso já é proibido; a exceção — encostar só no ponto da
 * base comum — é tratada por quem chama (ver `contatoEntreTrechos`).
 */
export function segmentosSeCruzam(p1: Ponto, p2: Ponto, q1: Ponto, q2: Ponto): boolean {
  return contatoSegmentos(p1, p2, q1, q2) !== "nenhum";
}

/** Ponto de interseção das retas p1–p2 e q1–q2 (ou o ponto médio do contato, se paralelas). */
export function pontoDeContato(p1: Ponto, p2: Ponto, q1: Ponto, q2: Ponto): Ponto {
  const d = (p2.x - p1.x) * (q2.y - q1.y) - (p2.y - p1.y) * (q2.x - q1.x);
  if (Math.abs(d) < EPS_AREA) {
    // colineares/paralelos: a ponta de um que está sobre o outro
    for (const c of [q1, q2]) if (orientacao(p1, p2, c) === 0 && noSegmento(p1, p2, c)) return c;
    for (const c of [p1, p2]) if (orientacao(q1, q2, c) === 0 && noSegmento(q1, q2, c)) return c;
    return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  }
  const t = ((q1.x - p1.x) * (q2.y - q1.y) - (q1.y - p1.y) * (q2.x - q1.x)) / d;
  return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
}

/**
 * Contato entre trechos de equipes diferentes, com a exceção do sweep (caso A): duas rotas que
 * saem da MESMA base podem encostar no ponto da base — mas não sair juntas na mesma direção.
 */
export function contatoEntreTrechos(
  s: { a: Ponto; b: Ponto },
  t: { a: Ponto; b: Ponto },
  baseComum: Ponto | null,
): TipoContato {
  const c = contatoSegmentos(s.a, s.b, t.a, t.b);
  if (c !== "toque" || !baseComum) return c;
  const sNaBase = mesmoPonto(s.a, baseComum) || mesmoPonto(s.b, baseComum);
  const tNaBase = mesmoPonto(t.a, baseComum) || mesmoPonto(t.b, baseComum);
  if (!sNaBase || !tNaBase) return c;
  // as duas pontas na base: só conta se o contato não for apenas a base
  const sOutro = mesmoPonto(s.a, baseComum) ? s.b : s.a;
  const tOutro = mesmoPonto(t.a, baseComum) ? t.b : t.a;
  if (mesmoPonto(sOutro, baseComum) || mesmoPonto(tOutro, baseComum)) return "nenhum";
  const colinear = orientacao(baseComum, sOutro, tOutro) === 0;
  const mesmoLado =
    (sOutro.x - baseComum.x) * (tOutro.x - baseComum.x) +
      (sOutro.y - baseComum.y) * (tOutro.y - baseComum.y) >
    0;
  return colinear && mesmoLado ? "sobreposicao" : "nenhum";
}

/** Envoltória convexa (cadeia monótona de Andrew), no sentido anti-horário, sem colineares. */
export function envoltoriaConvexa<T extends Ponto>(pontos: T[]): T[] {
  const ps = [...pontos].sort((a, b) => a.x - b.x || a.y - b.y);
  if (ps.length <= 2) return ps;
  const cruz = (o: Ponto, a: Ponto, b: Ponto) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const inf: T[] = [];
  for (const p of ps) {
    while (inf.length >= 2 && cruz(inf[inf.length - 2]!, inf[inf.length - 1]!, p) <= 0) inf.pop();
    inf.push(p);
  }
  const sup: T[] = [];
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i]!;
    while (sup.length >= 2 && cruz(sup[sup.length - 2]!, sup[sup.length - 1]!, p) <= 0) sup.pop();
    sup.push(p);
  }
  inf.pop();
  sup.pop();
  return [...inf, ...sup];
}

export const dist2 = (a: Ponto, b: Ponto) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const distPlano = (a: Ponto, b: Ponto) => Math.sqrt(dist2(a, b));

/** Distância do ponto p ao segmento a–b. */
export function distPontoSegmento(p: Ponto, a: Ponto, b: Ponto): number {
  const l2 = dist2(a, b);
  if (l2 < 1e-18) return distPlano(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2));
  return distPlano(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
}
