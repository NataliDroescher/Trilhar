/**
 * Medidas de um plano para os testes, implementadas aqui de forma independente do motor
 * (servem de "oráculo"): cruzamentos em linha reta na projeção do mapa (Web Mercator),
 * km totais e carga por equipe.
 */
import type { Equipe, LatLng, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import type { DistanciaFn } from "@/lib/routing/distance";

interface P {
  x: number;
  y: number;
}

const merc = (p: LatLng): P => ({
  x: (p.lng * Math.PI) / 180,
  y: Math.log(Math.tan(Math.PI / 4 + (p.lat * Math.PI) / 360)),
});

const EPS = 1e-15;
function orient(a: P, b: P, c: P): number {
  const v = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return Math.abs(v) < EPS ? 0 : v > 0 ? 1 : -1;
}
const naCaixa = (a: P, b: P, c: P) =>
  Math.min(a.x, b.x) - 1e-12 <= c.x &&
  c.x <= Math.max(a.x, b.x) + 1e-12 &&
  Math.min(a.y, b.y) - 1e-12 <= c.y &&
  c.y <= Math.max(a.y, b.y) + 1e-12;
const igual = (a: P, b: P) => Math.abs(a.x - b.x) < 1e-12 && Math.abs(a.y - b.y) < 1e-12;

/** Os segmentos têm algum ponto em comum (atravessam, encostam ou se sobrepõem)? */
export function tocam(a: P, b: P, c: P, d: P): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  return (
    (o1 === 0 && naCaixa(a, b, c)) ||
    (o2 === 0 && naCaixa(a, b, d)) ||
    (o3 === 0 && naCaixa(c, d, a)) ||
    (o4 === 0 && naCaixa(c, d, b))
  );
}

/** Atravessam de verdade (sem contar pontas encostadas). */
function atravessam(a: P, b: P, c: P, d: P): boolean {
  return orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
}

interface Seg {
  eq: string;
  k: number;
  a: P;
  b: P;
}

function segmentos(
  rotas: Rotas,
  equipes: Equipe[],
  porId: ReadonlyMap<string, Parada>,
  retornar: boolean,
): Map<string, Seg[]> {
  const m = new Map<string, Seg[]>();
  for (const e of equipes) {
    const vs = (rotas[e.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p);
    if (!vs.length) continue;
    const nos = [e.base, ...vs, ...(retornar ? [e.base] : [])].map(merc);
    const segs: Seg[] = [];
    for (let k = 0; k < nos.length - 1; k++) segs.push({ eq: e.id, k, a: nos[k]!, b: nos[k + 1]! });
    m.set(e.id, segs);
  }
  return m;
}

export interface MedidaPlano {
  /** Pares de trechos de equipes diferentes que se tocam (encostar só na base comum não conta). */
  cruzamentosEntreEquipes: number;
  /** Pares de trechos não vizinhos da mesma rota que se atravessam. */
  autoCruzamentos: number;
  kmTotal: number;
  paradas: number;
  naoAtendidas: number;
  carga: { equipe: string; paradas: number; notas: number; minutos: number; km: number }[];
}

export function medirPlano(opts: {
  rotas: Rotas;
  naoAtendidas?: NaoAtendida[];
  equipes: Equipe[];
  porId: ReadonlyMap<string, Parada>;
  retornar: boolean;
  dist: DistanciaFn;
  preparoMin?: number | undefined;
}): MedidaPlano {
  const { rotas, equipes, porId, retornar, dist } = opts;
  const segs = segmentos(rotas, equipes, porId, retornar);
  const bases = new Map(equipes.map((e) => [e.id, merc(e.base)]));
  let entre = 0;
  let auto = 0;
  const ids = [...segs.keys()];
  for (let x = 0; x < ids.length; x++) {
    const sa = segs.get(ids[x]!)!;
    // auto-cruzamento
    for (let i = 0; i < sa.length; i++)
      for (let j = i + 2; j < sa.length; j++) {
        if (retornar && i === 0 && j === sa.length - 1) continue; // fecham na base
        const s = sa[i]!;
        const t = sa[j]!;
        if (igual(s.a, s.b) || igual(t.a, t.b)) continue;
        if (atravessam(s.a, s.b, t.a, t.b)) auto++;
      }
    for (let y = x + 1; y < ids.length; y++) {
      const sb = segs.get(ids[y]!)!;
      const ba = bases.get(ids[x]!)!;
      const bb = bases.get(ids[y]!)!;
      const baseComum = igual(ba, bb) ? ba : null;
      for (const s of sa)
        for (const t of sb) {
          if (!tocam(s.a, s.b, t.a, t.b)) continue;
          if (baseComum) {
            const sNaBase = igual(s.a, baseComum) || igual(s.b, baseComum);
            const tNaBase = igual(t.a, baseComum) || igual(t.b, baseComum);
            if (sNaBase && tNaBase) {
              // só encostam na base, a não ser que saiam na mesma direção (sobrepostos)
              const sOutro = igual(s.a, baseComum) ? s.b : s.a;
              const tOutro = igual(t.a, baseComum) ? t.b : t.a;
              const colinear = orient(baseComum, sOutro, tOutro) === 0;
              const mesmoLado =
                (sOutro.x - baseComum.x) * (tOutro.x - baseComum.x) +
                  (sOutro.y - baseComum.y) * (tOutro.y - baseComum.y) >
                0;
              if (!(colinear && mesmoLado)) continue;
            }
          }
          entre++;
        }
    }
  }
  const carga = equipes.map((e) => {
    const vs = (rotas[e.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p);
    const nos: LatLng[] = [e.base, ...vs, ...(retornar && vs.length ? [e.base] : [])];
    let km = 0;
    for (let k = 0; k < nos.length - 1; k++) km += dist(nos[k]!, nos[k + 1]!);
    return {
      equipe: e.nome,
      paradas: vs.length,
      notas: vs.reduce((s, v) => s + v.notas.length, 0),
      minutos: vs.reduce((s, v) => s + v.tempoMin + (opts.preparoMin ?? 0), 0),
      km,
    };
  });
  return {
    cruzamentosEntreEquipes: entre,
    autoCruzamentos: auto,
    kmTotal: carga.reduce((s, c) => s + c.km, 0),
    paradas: carga.reduce((s, c) => s + c.paradas, 0),
    naoAtendidas: opts.naoAtendidas?.length ?? 0,
    carga,
  };
}

/** Resumo de uma medida em texto (para o relatório antes/depois). */
export function resumoMedida(nome: string, m: MedidaPlano): string {
  const usadas = m.carga.filter((c) => c.paradas > 0);
  const min = usadas.map((c) => c.minutos);
  const media = min.reduce((a, b) => a + b, 0) / Math.max(1, min.length);
  const desvio = usadas.length
    ? Math.max(...min.map((x) => Math.abs(x - media) / Math.max(1, media)))
    : 0;
  return [
    `${nome}: cruzamentos entre equipes ${m.cruzamentosEntreEquipes} · auto-cruzamentos ${m.autoCruzamentos} · ` +
      `km ${m.kmTotal.toFixed(1)} · paradas ${m.paradas} · não atendidas ${m.naoAtendidas} · ` +
      `equipes usadas ${usadas.length}/${m.carga.length} · maior desvio de carga (min) ${(desvio * 100).toFixed(0)}%`,
    ...m.carga.map(
      (c) =>
        `   ${c.equipe.padEnd(16)} paradas ${String(c.paradas).padStart(3)} · notas ${String(c.notas).padStart(3)} · ${String(Math.round(c.minutos)).padStart(4)} min · ${c.km.toFixed(1).padStart(6)} km`,
    ),
  ].join("\n");
}
