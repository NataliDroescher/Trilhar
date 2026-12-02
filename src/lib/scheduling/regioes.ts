/**
 * Divisão das notas em regiões convexas, uma por equipe — base da garantia de "rotas de
 * equipes diferentes nunca se cruzam":
 *
 *   se a rota de cada equipe (base + paradas) fica inteira dentro de uma região convexa só dela,
 *   e as regiões não se sobrepõem, as rotas não se cruzam (dentro de uma região convexa, o
 *   segmento entre dois pontos dela fica sempre dentro dela).
 *
 * Caso B — bases diferentes: DIAGRAMA DE POTÊNCIA (Voronoi ponderado). A nota vai para a base
 * que minimiza dist(nota, base)² − w. As células são sempre convexas. Os pesos w são ajustados
 * aos poucos para equilibrar a carga (critério e tolerância configuráveis), sem que a base de
 * uma equipe saia da própria célula. Se uma nota cai na célula de uma base que não a alcança
 * (raio máximo, padrão 90 km), o peso de uma base vizinha que alcança é aumentado até a
 * fronteira incluir a nota; se não der, a nota fica "sem equipe", com o motivo.
 *
 * Caso A — equipes que saem da MESMA base: SWEEP ANGULAR. As notas são ordenadas pelo ângulo
 * em torno da base, o corte começa no maior vazio angular e a lista é dividida em fatias
 * contíguas equilibradas. Cada fatia (setor) tem menos de 180°, para ser convexa.
 *
 * Os dois se combinam: bases com mais de uma equipe recebem uma célula do diagrama, que é
 * dividida em setores entre as equipes daquela base.
 *
 * Toda a geometria usa a projeção do mapa (ver src/lib/geometria/plano.ts).
 */
import {
  raioEfetivoKm,
  type Configuracao,
  type Equipe,
  type LatLng,
  type NaoAtendida,
  type Parada,
} from "@/lib/domain/types";
import { haversineKm, type DistanciaFn } from "@/lib/routing/distance";
import { dist2, projecaoPara, type Ponto } from "@/lib/geometria/plano";

export type CriterioCarga = "notas" | "tempo" | "distancia";

export const CRITERIO_CARGA_PADRAO: CriterioCarga = "tempo";
/** Desvio de carga aceito em relação ao alvo de cada equipe (%). */
export const TOLERANCIA_CARGA_PADRAO = 15;
/** Bases a menos disso (km) são a mesma base. */
const MESMA_BASE_KM = 0.05;
const MAX_ITER_PESOS = 300;
/** Pontos de partida testados no sweep (os maiores vazios angulares). */
const MAX_INICIOS_SWEEP = 8;

export interface EntradaParticao {
  /** Notas (visitas) livres a dividir. */
  visitas: Parada[];
  equipes: Equipe[];
  /** Visitas que já são de uma equipe (travadas / rotas mantidas): contam na carga dela. */
  fixas?: Record<string, Parada[]>;
  cfg: Configuracao;
  /** Distância usada no raio máximo (estrada, se houver matriz). */
  dist: DistanciaFn;
  /**
   * Deslocamento manual da fronteira (km² somados ao peso de cada equipe depois do
   * equilíbrio). Usado pelo reparo do modo ruas para regerar só duas rotas.
   */
  ajustePesos?: Record<string, number> | undefined;
}

export type MetodoParticao = "uma_equipe" | "setores" | "potencia" | "potencia_setores";

export interface ResultadoParticao {
  /** visita → equipe dona da região. */
  regiao: Map<string, string>;
  /** Visitas que nenhuma região pode receber, com o motivo. */
  semEquipe: NaoAtendida[];
  metodo: MetodoParticao;
  /** Carga (no critério escolhido) de cada equipe, incluindo as fixas. */
  carga: Record<string, number>;
  /** Carga-alvo de cada equipe. */
  alvo: Record<string, number>;
  /** Maior desvio relativo |carga − alvo| / alvo entre as equipes com alvo > 0. */
  desvioMax: number;
  criterio: CriterioCarga;
  avisos: string[];
}

interface Sitio {
  base: LatLng;
  p: Ponto;
  equipes: Equipe[];
  /** Capacidade relativa: soma das jornadas. */
  cap: number;
}

export function criterioCarga(cfg: Configuracao): CriterioCarga {
  return cfg.criterioCarga ?? CRITERIO_CARGA_PADRAO;
}

export function toleranciaCarga(cfg: Configuracao): number {
  const t = cfg.toleranciaCargaPct ?? TOLERANCIA_CARGA_PADRAO;
  return Math.max(0, t) / 100;
}

/** Carga de uma visita no critério (distância: ida e volta à base, como aproximação). */
function cargaVisita(v: Parada, criterio: CriterioCarga, cfg: Configuracao, kmBase: number) {
  if (criterio === "notas") return Math.max(1, v.notas.length);
  if (criterio === "distancia") return 2 * kmBase;
  return v.tempoMin + (cfg.tempoPreparoMin ?? 0);
}

/** Alvos proporcionais à capacidade, limitados ao que cada um alcança (enchimento por níveis). */
function distribuirAlvos(total: number, cap: number[], maximo: number[]): number[] {
  const alvo = cap.map(() => 0);
  const livres = new Set(cap.map((_, i) => i).filter((i) => maximo[i]! > 0 && cap[i]! > 0));
  let resto = total;
  while (livres.size && resto > 1e-9) {
    const somaCap = [...livres].reduce((s, i) => s + cap[i]!, 0);
    const cota = resto / somaCap;
    const saturados = [...livres].filter((i) => cap[i]! * cota >= maximo[i]! - alvo[i]!);
    if (!saturados.length) {
      for (const i of livres) alvo[i]! += cap[i]! * cota;
      break;
    }
    for (const i of saturados) {
      resto -= maximo[i]! - alvo[i]!;
      alvo[i] = maximo[i]!;
      livres.delete(i);
    }
  }
  return alvo;
}

export function particionar(e: EntradaParticao): ResultadoParticao {
  const { cfg, dist } = e;
  const criterio = criterioCarga(cfg);
  const tol = toleranciaCarga(cfg);
  const avisos: string[] = [];
  const regiao = new Map<string, string>();
  const semEquipe: NaoAtendida[] = [];
  const carga: Record<string, number> = {};
  const alvo: Record<string, number> = {};
  for (const eq of e.equipes) {
    carga[eq.id] = 0;
    alvo[eq.id] = 0;
  }
  if (!e.equipes.length) {
    for (const v of e.visitas)
      semEquipe.push({ idEquipamento: v.id, motivo: "Sem equipe disponível" });
    return { regiao, semEquipe, metodo: "uma_equipe", carga, alvo, desvioMax: 0, criterio, avisos };
  }

  // Bases (sítios): equipes com a mesma base dividem uma célula.
  const proj = projecaoPara([...e.equipes.map((x) => x.base), ...e.visitas]);
  const sitios: Sitio[] = [];
  const sitioDe = new Map<string, number>();
  for (const eq of e.equipes) {
    let s = sitios.findIndex((x) => haversineKm(x.base, eq.base) <= MESMA_BASE_KM);
    if (s < 0) {
      sitios.push({ base: eq.base, p: proj(eq.base), equipes: [], cap: 0 });
      s = sitios.length - 1;
    }
    sitios[s]!.equipes.push(eq);
    sitios[s]!.cap += Math.max(0.1, eq.jornadaHoras);
    sitioDe.set(eq.id, s);
  }
  const S = sitios.length;
  const raio = new Map(e.equipes.map((x) => [x.id, raioEfetivoKm(x, cfg)]));
  const alcanca = (eq: Equipe, km: number) => {
    const r = raio.get(eq.id);
    return r === undefined || km <= r + 1e-9;
  };

  // Visitas fixas: carga e "âncoras" (pontos que a célula da equipe deveria conter).
  const cargaFixa = new Map<string, number>();
  const ancoras: { p: Ponto; s: number }[] = [];
  for (const eq of e.equipes) {
    const fx = e.fixas?.[eq.id] ?? [];
    let c = 0;
    for (const v of fx) {
      c += cargaVisita(v, criterio, cfg, dist(eq.base, v));
      ancoras.push({ p: proj(v), s: sitioDe.get(eq.id)! });
    }
    cargaFixa.set(eq.id, c);
  }

  // Visitas: distância até cada base, alcance e carga.
  interface Info {
    v: Parada;
    p: Ponto;
    km: number[];
    d2: number[];
    alcance: boolean[];
  }
  const infos: Info[] = [];
  for (const v of e.visitas) {
    const p = proj(v);
    const km = sitios.map((s) => dist(s.base, v));
    const alcance = sitios.map((s, i) => s.equipes.some((eq) => alcanca(eq, km[i]!)));
    if (!alcance.some(Boolean)) {
      const i = km.indexOf(Math.min(...km));
      const perto = sitios[i]!.equipes[0]!;
      const r = raio.get(perto.id);
      semEquipe.push({
        idEquipamento: v.id,
        motivo: "Fora do raio de todas as equipes",
        detalhes: [
          `Base mais próxima: ${perto.nome} a ${km[i]!.toFixed(1)} km${r !== undefined ? ` (máximo ${r} km)` : ""}`,
        ],
      });
      continue;
    }
    infos.push({ v, p, km, d2: sitios.map((s) => dist2(p, s.p)), alcance });
  }
  const cargaEm = (x: Info, s: number) => cargaVisita(x.v, criterio, cfg, x.km[s]!);

  // ---- 1. Células do diagrama de potência (uma por base) ----
  const dono = new Int32Array(infos.length);
  const pesos = new Float64Array(S);
  const capS = sitios.map((s) => s.cap);
  const fixaS = sitios.map((s) => s.equipes.reduce((a, eq) => a + (cargaFixa.get(eq.id) ?? 0), 0));
  const totalCarga =
    fixaS.reduce((a, b) => a + b, 0) +
    infos.reduce(
      (a, x) => a + Math.min(...x.km.map((_, s) => (x.alcance[s] ? cargaEm(x, s) : Infinity))),
      0,
    );
  const maxAlcance = sitios.map(
    (_, s) => fixaS[s]! + infos.reduce((a, x) => a + (x.alcance[s] ? cargaEm(x, s) : 0), 0),
  );
  const alvoS = distribuirAlvos(totalCarga, capS, maxAlcance).map((a, s) => Math.max(a, fixaS[s]!));

  const atribuir = (w: Float64Array, destino: Int32Array) => {
    for (let i = 0; i < infos.length; i++) {
      const d2 = infos[i]!.d2;
      let melhor = 0;
      let mv = d2[0]! - w[0]!;
      for (let s = 1; s < S; s++) {
        const val = d2[s]! - w[s]!;
        if (val < mv - 1e-12) {
          mv = val;
          melhor = s;
        }
      }
      destino[i] = melhor;
    }
  };
  const donoDoPonto = (p: Ponto, w: Float64Array) => {
    let melhor = 0;
    let mv = Infinity;
    for (let s = 0; s < S; s++) {
      const val = dist2(p, sitios[s]!.p) - w[s]!;
      if (val < mv - 1e-12) {
        mv = val;
        melhor = s;
      }
    }
    return melhor;
  };
  const avaliar = (destino: Int32Array) => {
    const cargaS = [...fixaS];
    let orfas = 0;
    for (let i = 0; i < infos.length; i++) {
      const s = destino[i]!;
      if (!infos[i]!.alcance[s]) orfas++;
      else cargaS[s]! += cargaEm(infos[i]!, s);
    }
    let desvio = 0;
    for (let s = 0; s < S; s++)
      if (alvoS[s]! > 1e-9) desvio = Math.max(desvio, Math.abs(cargaS[s]! - alvoS[s]!) / alvoS[s]!);
    return { cargaS, orfas, desvio };
  };

  if (S > 1) {
    const D2 = sitios.map((a) => sitios.map((b) => dist2(a.p, b.p)));
    // Escala de cada célula (km²): mudar o peso em δ desloca a fronteira com a vizinha j em
    // δ / (2·|b_i − b_j|). Com a escala = distância² até a base vizinha mais próxima, o passo
    // (que começa em 0,5 e diminui) move a fronteira uma fração do espaço entre as bases.
    const escala = sitios.map((_, s) => {
      let min = Infinity;
      for (let j = 0; j < S; j++) if (j !== s) min = Math.min(min, D2[s]![j]!);
      return Math.max(0.25, min);
    });
    /** A base de cada equipe não pode sair da própria célula: w_j − w_i ≤ |b_i − b_j|². */
    const limitarPesos = (w: Float64Array) => {
      for (let passada = 0; passada < 8; passada++) {
        let mexeu = false;
        for (let i = 0; i < S; i++)
          for (let j = 0; j < S; j++) {
            if (i === j) continue;
            const lim = 0.95 * D2[i]![j]!;
            const excesso = w[j]! - w[i]! - lim;
            if (excesso > 1e-9) {
              w[j]! -= excesso / 2;
              w[i]! += excesso / 2;
              mexeu = true;
            }
          }
        if (!mexeu) break;
      }
    };
    const chave = (a: { orfas: number; desvio: number }) => [
      a.orfas,
      Math.max(0, a.desvio - tol),
      a.desvio,
    ];
    const melhorQue = (a: number[], b: number[]) => {
      for (let k = 0; k < a.length; k++) {
        if (a[k]! < b[k]! - 1e-9) return true;
        if (a[k]! > b[k]! + 1e-9) return false;
      }
      return false;
    };
    const w = new Float64Array(S);
    const tentativa = new Int32Array(infos.length);
    let melhorChave: number[] | null = null;
    for (let it = 0; it < MAX_ITER_PESOS; it++) {
      atribuir(w, tentativa);
      const a = avaliar(tentativa);
      const k = chave(a);
      if (!melhorChave || melhorQue(k, melhorChave)) {
        melhorChave = k;
        pesos.set(w);
        dono.set(tentativa);
      }
      if (a.orfas === 0 && a.desvio <= tol) break;
      // Equilíbrio: quem tem pouca carga cresce, quem tem muita encolhe.
      const passo = 0.5 / (1 + it / 40);
      for (let s = 0; s < S; s++) {
        if (alvoS[s]! <= 1e-9) continue;
        const rel = Math.max(-1, Math.min(1, (alvoS[s]! - a.cargaS[s]!) / alvoS[s]!));
        w[s]! += passo * escala[s]! * rel;
      }
      // Raio: a nota que caiu numa célula cuja base não a alcança puxa a fronteira de uma base
      // vizinha que alcança (o menor aumento de peso que basta).
      const aumento = new Float64Array(S);
      const empurrar = (d2: (s: number) => number, s0: number, podeIr: (s: number) => boolean) => {
        let melhor = -1;
        let falta = Infinity;
        for (let s = 0; s < S; s++) {
          if (s === s0 || !podeIr(s)) continue;
          const f = d2(s) - w[s]! - (d2(s0) - w[s0]!);
          if (f < falta) {
            falta = f;
            melhor = s;
          }
        }
        if (melhor >= 0)
          aumento[melhor] = Math.max(aumento[melhor]!, falta + 0.01 * escala[melhor]!);
      };
      for (let i = 0; i < infos.length; i++) {
        const x = infos[i]!;
        const s0 = tentativa[i]!;
        if (!x.alcance[s0])
          empurrar(
            (s) => x.d2[s]!,
            s0,
            (s) => x.alcance[s]!,
          );
      }
      for (const an of ancoras) {
        const s0 = donoDoPonto(an.p, w);
        if (s0 !== an.s) {
          const f = dist2(an.p, sitios[an.s]!.p) - w[an.s]! - (dist2(an.p, sitios[s0]!.p) - w[s0]!);
          aumento[an.s] = Math.max(aumento[an.s]!, f * 0.5 + 0.01 * escala[an.s]!);
        }
      }
      for (let s = 0; s < S; s++) w[s]! += aumento[s]!;
      limitarPesos(w);
      // só as diferenças importam: centraliza
      const media = w.reduce((a2, b) => a2 + b, 0) / S;
      for (let s = 0; s < S; s++) w[s]! -= media;
    }
  }

  if (S > 1 && e.ajustePesos) {
    for (let s = 0; s < S; s++)
      for (const eq of sitios[s]!.equipes) pesos[s]! += e.ajustePesos[eq.id] ?? 0;
    atribuir(pesos, dono);
  }

  // Notas que, no fim, ficaram na célula de uma base que não as alcança.
  const porSitio: Info[][] = sitios.map(() => []);
  for (let i = 0; i < infos.length; i++) {
    const x = infos[i]!;
    const s = dono[i]!;
    if (x.alcance[s]) {
      porSitio[s]!.push(x);
      continue;
    }
    const eq = sitios[s]!.equipes[0]!;
    semEquipe.push({
      idEquipamento: x.v.id,
      motivo: "Fora do raio da equipe da região",
      detalhes: [
        `Fica na região de ${eq.nome}, a ${x.km[s]!.toFixed(1)} km da base (máximo ${raio.get(eq.id)} km).`,
        "As equipes que alcançam a nota não conseguem incluí-la na própria região sem que as rotas se cruzem.",
      ],
    });
  }

  // ---- 2. Setores dentro de cada base com mais de uma equipe (sweep angular) ----
  for (let s = 0; s < S; s++) {
    const sit = sitios[s]!;
    const lista = porSitio[s]!;
    const cargaSit = fixaS[s]! + lista.reduce((a, x) => a + cargaEm(x, s), 0);
    if (sit.equipes.length === 1) {
      const eq = sit.equipes[0]!;
      for (const x of lista) regiao.set(x.v.id, eq.id);
      carga[eq.id] = cargaSit;
      alvo[eq.id] = alvoS[s]!;
      continue;
    }
    const fatias = setores(
      lista.map((x) => ({ x, p: x.p, carga: cargaEm(x, s) })),
      sit.p,
      sit.equipes.map((eq) => {
        const parte = (cargaSit * Math.max(0.1, eq.jornadaHoras)) / sit.cap;
        return Math.max(0, parte - (cargaFixa.get(eq.id) ?? 0));
      }),
      tol,
    );
    if (fatias.aviso) avisos.push(`${sit.equipes.map((q) => q.nome).join(", ")}: ${fatias.aviso}`);
    sit.equipes.forEach((eq, k) => {
      let c = cargaFixa.get(eq.id) ?? 0;
      for (const item of fatias.grupos[k]!) {
        if (!alcanca(eq, item.x.km[s]!)) {
          semEquipe.push({
            idEquipamento: item.x.v.id,
            motivo: "Fora do raio da equipe da região",
            detalhes: [
              `Fica no setor de ${eq.nome}, a ${item.x.km[s]!.toFixed(1)} km da base (máximo ${raio.get(eq.id)} km).`,
            ],
          });
          continue;
        }
        regiao.set(item.x.v.id, eq.id);
        c += item.carga;
      }
      carga[eq.id] = c;
      alvo[eq.id] = (cargaSit * Math.max(0.1, eq.jornadaHoras)) / sit.cap;
    });
  }

  let desvioMax = 0;
  for (const eq of e.equipes)
    if (alvo[eq.id]! > 1e-9)
      desvioMax = Math.max(desvioMax, Math.abs(carga[eq.id]! - alvo[eq.id]!) / alvo[eq.id]!);
  if (desvioMax > tol + 1e-9) {
    const pior = e.equipes
      .filter((x) => alvo[x.id]! > 1e-9)
      .sort(
        (a, b) =>
          Math.abs(carga[b.id]! - alvo[b.id]!) / alvo[b.id]! -
          Math.abs(carga[a.id]! - alvo[a.id]!) / alvo[a.id]!,
      )[0];
    avisos.push(
      `Carga fora da tolerância: desvio de ${Math.round(desvioMax * 100)}% (limite ${Math.round(tol * 100)}%)` +
        (pior ? `, maior em ${pior.nome}` : "") +
        ". Equilibrar mais exigiria tirar a base de uma equipe da própria região, passar do raio" +
        " máximo ou dividir notas no mesmo ponto — o que deixaria as rotas se cruzarem.",
    );
  }
  const metodo: MetodoParticao =
    S === 1
      ? sitios[0]!.equipes.length === 1
        ? "uma_equipe"
        : "setores"
      : sitios.every((x) => x.equipes.length === 1)
        ? "potencia"
        : "potencia_setores";
  return { regiao, semEquipe, metodo, carga, alvo, desvioMax, criterio, avisos };
}

/**
 * Sweep angular: divide os itens em K fatias contíguas por ângulo em torno do centro,
 * começando no maior vazio angular (ou num dos seguintes, se equilibrar melhor), equilibrando
 * a carga (alvo por fatia) e sem fatia de 180° ou mais (setor não convexo). Itens no mesmo
 * ângulo (colineares com o centro, ou duplicados no mesmo endereço) ficam sempre na mesma fatia.
 */
export function setores<T extends { p: Ponto; carga: number }>(
  itens: T[],
  centro: Ponto,
  alvos: number[],
  tol: number,
): { grupos: T[][]; aviso?: string } {
  const K = alvos.length;
  const grupos: T[][] = alvos.map(() => []);
  if (!itens.length) return { grupos };
  if (K === 1) {
    grupos[0]!.push(...itens);
    return { grupos };
  }
  // Itens em cima da base não têm ângulo: entram depois, na fatia mais folgada.
  const naBase: T[] = [];
  const comAngulo: { item: T; ang: number }[] = [];
  for (const item of itens) {
    const dx = item.p.x - centro.x;
    const dy = item.p.y - centro.y;
    if (dx * dx + dy * dy < 1e-8) naBase.push(item);
    else comAngulo.push({ item, ang: Math.atan2(dy, dx) });
  }
  comAngulo.sort((a, b) => a.ang - b.ang);
  // Agrupa ângulos iguais.
  const raios: { ang: number; itens: T[]; carga: number }[] = [];
  for (const c of comAngulo) {
    const ult = raios[raios.length - 1];
    if (ult && Math.abs(c.ang - ult.ang) < 1e-9) {
      ult.itens.push(c.item);
      ult.carga += c.item.carga;
    } else raios.push({ ang: c.ang, itens: [c.item], carga: c.item.carga });
  }
  const m = raios.length;
  // Vazios angulares entre raios consecutivos: o corte começa logo depois de um vazio. O maior
  // vazio é o preferido (nenhum setor fica dividido no meio de um aglomerado); os seguintes só
  // são usados se equilibrarem melhor a carga.
  const vazios = raios
    .map((r, i) => {
      const prox = i + 1 < m ? raios[i + 1]!.ang : raios[0]!.ang + 2 * Math.PI;
      return { inicio: (i + 1) % m, vazio: prox - r.ang };
    })
    .sort((a, b) => b.vazio - a.vazio || a.inicio - b.inicio);
  const inicios = vazios.slice(0, Math.min(m, MAX_INICIOS_SWEEP)).map((v) => v.inicio);

  type Custo = [number, number];
  const menor = (a: Custo, b: Custo) =>
    a[0] < b[0] - 1e-12 || (Math.abs(a[0] - b[0]) <= 1e-12 && a[1] < b[1] - 1e-12);

  /** Programação dinâmica: K fatias contíguas a partir de `inicio` → [excesso, desvio máx.]. */
  const resolver = (inicio: number, limitarAbertura: boolean) => {
    const ordem = [...raios.slice(inicio), ...raios.slice(0, inicio)];
    const phi = ordem.map((r) => {
      let a = r.ang - ordem[0]!.ang;
      while (a < 0) a += 2 * Math.PI;
      return a;
    });
    const acum = [0];
    for (const r of ordem) acum.push(acum[acum.length - 1]! + r.carga);
    const INF: Custo = [Infinity, Infinity];
    const f: Custo[][] = Array.from({ length: K + 1 }, () =>
      Array.from({ length: m + 1 }, () => INF),
    );
    const de: number[][] = Array.from({ length: K + 1 }, () => new Array<number>(m + 1).fill(-1));
    f[0]![0] = [0, 0];
    for (let k = 1; k <= K; k++) {
      const alvo = alvos[k - 1]!;
      for (let i = 0; i <= m; i++) {
        // a última fatia precisa terminar no fim
        if (k === K && i !== m) continue;
        for (let j = 0; j <= i; j++) {
          const prev = f[k - 1]![j]!;
          if (prev[0] === Infinity) continue;
          if (limitarAbertura && i > j && phi[i - 1]! - phi[j]! >= Math.PI - 1e-9) continue;
          const c = acum[i]! - acum[j]!;
          const desvio = alvo > 1e-9 ? Math.abs(c - alvo) / alvo : c > 0 ? 1 : 0;
          const cand: Custo = [
            Math.max(prev[0], Math.max(0, desvio - tol)),
            Math.max(prev[1], desvio),
          ];
          if (menor(cand, f[k]![i]!)) {
            f[k]![i] = cand;
            de[k]![i] = j;
          }
        }
      }
    }
    const custo = f[K]![m]!;
    if (custo[0] === Infinity) return null;
    const fatias: (typeof raios)[] = [];
    let i = m;
    for (let k = K; k >= 1; k--) {
      const j = de[k]![i]!;
      fatias.unshift(ordem.slice(j, i));
      i = j;
    }
    return { custo, fatias };
  };

  let melhor: { custo: Custo; fatias: (typeof raios)[] } | null = null;
  for (const inicio of inicios) {
    const r = resolver(inicio, true);
    // só troca o maior vazio por outro ponto de partida se equilibrar melhor
    if (r && (!melhor || menor(r.custo, melhor.custo))) melhor = r;
    if (melhor && melhor.custo[0] === 0) break;
  }
  let aviso: string | undefined;
  if (!melhor) {
    melhor = resolver(inicios[0]!, false)!;
    aviso =
      "as notas ficam muito espalhadas ao redor da base: algum setor passou de 180° e a garantia de não cruzar depende da validação final";
  }
  melhor.fatias.forEach((fatia, k) => {
    for (const r of fatia) grupos[k]!.push(...r.itens);
  });
  // Notas em cima da base: na fatia com mais folga em relação ao alvo.
  for (const item of naBase) {
    let melhor = 0;
    let folga = -Infinity;
    grupos.forEach((g, k) => {
      const c = g.reduce((a, x) => a + x.carga, 0);
      const f = alvos[k]! - c;
      if (f > folga) {
        folga = f;
        melhor = k;
      }
    });
    grupos[melhor]!.push(item);
  }
  return aviso ? { grupos, aviso } : { grupos };
}
