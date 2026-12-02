/**
 * Rotas de equipes diferentes nunca se cruzam (regra rígida): divisão em regiões convexas
 * (sweep angular com a mesma base; diagrama de potência com bases diferentes) + validação.
 *
 * Em todos os cenários, para todos os perfis, confere:
 * - zero cruzamentos/contatos entre equipes e nenhum conflito devolvido pelo motor;
 * - toda nota atribuída OU listada como "sem equipe", com motivo (e nunca as duas coisas);
 * - nenhuma rota com auto-cruzamento;
 * - carga das regiões dentro da tolerância.
 */
import { describe, expect, it } from "vitest";
import type { Configuracao, Equipe, LatLng, Parada } from "@/lib/domain/types";
import { programar, PERFIS, type ResultadoProgramacao } from "@/lib/scheduling";
import { particionar } from "@/lib/scheduling/regioes";
import { medirPlano } from "../helpers/medidas";
import { cfgTeste, distTeste, equipe, parada } from "../helpers/fabricas";

const BASE: LatLng = { lat: -30, lng: -51 };
const KM_LAT = 111.2;

/** Ponto a `km` da origem na direção `graus` (0 = leste, 90 = norte). */
function ponto(origem: LatLng, km: number, graus: number): LatLng {
  const a = (graus * Math.PI) / 180;
  return {
    lat: origem.lat + (km * Math.sin(a)) / KM_LAT,
    lng: origem.lng + (km * Math.cos(a)) / (KM_LAT * Math.cos((origem.lat * Math.PI) / 180)),
  };
}

function nota(id: string, p: LatLng, over: Parameters<typeof parada>[3] = {}): Parada {
  return parada(id, p.lat, p.lng, { tempoMin: 10, ...over });
}

function eq(id: string, p: LatLng, over: Partial<Equipe> = {}): Equipe {
  return equipe(id, p.lat, p.lng, { jornadaHoras: 24, maxServicos: 500, kmMax: 5000, ...over });
}

/** Aleatório reproduzível (mulberry32). */
function aleatorio(semente: number) {
  let s = semente;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CFG: Configuracao = {
  ...cfgTeste,
  velocidadeKmh: 60,
  raioMaxBaseKm: 90,
  criterioCarga: "notas",
  toleranciaCargaPct: 15,
};

function rodar(paradas: Parada[], equipes: Equipe[], cfg: Configuracao, perfilId: string) {
  return programar({ paradas, equipes, fixas: {}, cfg: { ...cfg, perfilId }, dist: distTeste });
}

function verificar(
  r: ResultadoProgramacao,
  paradas: Parada[],
  equipes: Equipe[],
  cfg: Configuracao,
  opts: { cargaNasRotas?: boolean } = {},
) {
  const porId = new Map(paradas.map((p) => [p.id, p]));
  const m = medirPlano({
    rotas: r.rotas,
    naoAtendidas: r.naoAtendidas,
    equipes,
    porId,
    retornar: cfg.retornarBase,
    dist: distTeste,
  });
  expect(r.conflitos).toEqual([]);
  expect(m.cruzamentosEntreEquipes).toBe(0);
  expect(m.autoCruzamentos).toBe(0);
  expect(r.autoCruzamentos).toEqual([]);

  // cada nota: atribuída uma única vez OU sem equipe com motivo
  const atribuidas = Object.values(r.rotas).flat();
  expect(new Set(atribuidas).size).toBe(atribuidas.length);
  const sem = new Map(r.naoAtendidas.map((n) => [n.idEquipamento, n]));
  for (const p of paradas) {
    const naRota = atribuidas.includes(p.id);
    expect(
      naRota !== sem.has(p.id),
      `${p.id}: atribuída=${naRota} sem equipe=${sem.has(p.id)}`,
    ).toBe(true);
    if (!naRota) expect(sem.get(p.id)!.motivo.length).toBeGreaterThan(0);
  }

  // carga das regiões dentro da tolerância
  const tol = (cfg.toleranciaCargaPct ?? 15) / 100;
  expect(r.particao.desvioMax).toBeLessThanOrEqual(tol + 1e-9);
  if (opts.cargaNasRotas) {
    // com capacidade de sobra, toda nota da região entra na rota: a carga das rotas é a da divisão
    for (const e of equipes) {
      const notas = (r.rotas[e.id] ?? []).reduce((s, id) => s + porId.get(id)!.notas.length, 0);
      const alvo = r.particao.alvo[e.id] ?? 0;
      if (alvo > 0) expect(Math.abs(notas - alvo) / alvo).toBeLessThanOrEqual(tol + 1e-9);
    }
  }
  return m;
}

function todosOsPerfis(
  nome: string,
  paradas: Parada[],
  equipes: Equipe[],
  cfg: Configuracao = CFG,
  extra?: (r: ResultadoProgramacao) => void,
) {
  for (const retornarBase of [false, true])
    for (const p of PERFIS)
      it(`${nome} · ${p.id}${retornarBase ? " · volta à base" : ""}`, () => {
        const c = { ...cfg, retornarBase };
        const r = rodar(paradas, equipes, c, p.id);
        verificar(r, paradas, equipes, c, { cargaNasRotas: true });
        extra?.(r);
      });
}

describe("mesma base: sweep angular", () => {
  const circulo = Array.from({ length: 40 }, (_, i) => nota(`c${i}`, ponto(BASE, 10, i * 9 + 3)));

  for (const k of [3, 5]) {
    const equipes = Array.from({ length: k }, (_, i) => eq(`E${i + 1}`, BASE, { cor: i + 1 }));
    todosOsPerfis(`notas em círculo, ${k} equipes`, circulo, equipes, CFG, (r) => {
      expect(r.particao.metodo).toBe("setores");
      expect(r.naoAtendidas).toEqual([]);
    });
  }

  it("cada setor fica com menos de 180° e os setores não se sobrepõem", () => {
    const equipes = [eq("A", BASE), eq("B", BASE), eq("C", BASE)];
    const p = particionar({ visitas: circulo, equipes, cfg: CFG, dist: distTeste });
    const angulos = new Map<string, number[]>();
    for (const v of circulo) {
      const dono = p.regiao.get(v.id)!;
      const a = Math.atan2(
        v.lat - BASE.lat,
        (v.lng - BASE.lng) * Math.cos((BASE.lat * Math.PI) / 180),
      );
      angulos.set(dono, [...(angulos.get(dono) ?? []), a]);
    }
    expect(angulos.size).toBe(3);
    for (const as of angulos.values()) {
      // abertura do setor = 2π − maior vazio entre ângulos consecutivos
      const ord = [...as].sort((x, y) => x - y);
      let maiorVazio = ord[0]! + 2 * Math.PI - ord[ord.length - 1]!;
      for (let i = 1; i < ord.length; i++) maiorVazio = Math.max(maiorVazio, ord[i]! - ord[i - 1]!);
      expect(2 * Math.PI - maiorVazio).toBeLessThan(Math.PI);
    }
  });

  // dois aglomerados densos (20 notas cada) e um ponto isolado
  const rnd = aleatorio(7);
  const aglomerado = (pref: string, centro: LatLng) =>
    Array.from({ length: 20 }, (_, i) =>
      nota(`${pref}${i}`, ponto(centro, rnd() * 1.5, rnd() * 360)),
    );
  const clusters = [
    ...aglomerado("a", ponto(BASE, 12, 20)),
    ...aglomerado("b", ponto(BASE, 15, 150)),
    nota("iso", ponto(BASE, 25, 260)),
  ];
  todosOsPerfis("dois aglomerados e um ponto isolado, 3 equipes", clusters, [
    eq("A", BASE),
    eq("B", BASE),
    eq("C", BASE),
  ]);

  // colineares (no mesmo raio da base e numa reta fora da base) e duplicadas
  const colineares = [
    ...Array.from({ length: 6 }, (_, i) => nota(`r${i}`, ponto(BASE, 2 + i * 2, 90))),
    ...Array.from({ length: 9 }, (_, i) =>
      nota(`h${i}`, { lat: BASE.lat - 0.05, lng: BASE.lng - 0.1 + i * 0.025 }),
    ),
    ...Array.from({ length: 4 }, (_, i) => nota(`d${i}`, ponto(BASE, 7, 45))),
  ];
  todosOsPerfis(
    "notas colineares e duplicadas no mesmo endereço, 3 equipes",
    colineares,
    [eq("A", BASE), eq("B", BASE), eq("C", BASE)],
    CFG,
    (r) => {
      // notas no mesmo raio da base e no mesmo endereço ficam na mesma equipe
      const donoDe = (id: string) =>
        Object.entries(r.rotas).find(([, ids]) => ids.includes(id))?.[0];
      expect(new Set(["r0", "r1", "r2", "r3", "r4", "r5"].map(donoDe)).size).toBe(1);
      expect(new Set(["d0", "d1", "d2", "d3"].map(donoDe)).size).toBe(1);
    },
  );

  it("uma equipe só: pode passar de 180° (não há com quem cruzar)", () => {
    const r = rodar(circulo, [eq("A", BASE)], CFG, "prioridade");
    verificar(r, circulo, [eq("A", BASE)], CFG);
    expect(r.particao.metodo).toBe("uma_equipe");
    expect(r.rotas["A"]!.length).toBe(40);
  });
});

describe("bases diferentes: diagrama de potência", () => {
  // quatro bases ao redor da área atendida, a distâncias diferentes do centro
  const centro = ponto(BASE, 8, 20);
  const bases = [
    ponto(centro, 10, 30),
    ponto(centro, 14, 120),
    ponto(centro, 8, 210),
    ponto(centro, 12, 300),
  ];
  const equipes = bases.map((b, i) => eq(`B${i + 1}`, b, { cor: i + 1 }));
  const rnd = aleatorio(42);
  const espalhadas = Array.from({ length: 80 }, (_, i) =>
    nota(`n${i}`, ponto(centro, Math.sqrt(rnd()) * 22, rnd() * 360)),
  );
  todosOsPerfis("80 notas espalhadas, 4 bases", espalhadas, equipes, CFG, (r) => {
    expect(r.particao.metodo).toBe("potencia");
  });

  // demanda concentrada perto de uma base: o equilíbrio move a fronteira para as vizinhas
  const concentrada = [
    ...Array.from({ length: 30 }, (_, i) =>
      nota(`p${i}`, ponto(bases[0]!, 2 + rnd() * 8, rnd() * 360)),
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      nota(`q${i}`, ponto(bases[1]!, 2 + rnd() * 8, rnd() * 360)),
    ),
  ];
  it("base atrás de outra (geometria impede equilibrar): avisa, e as rotas continuam sem cruzar", () => {
    // todas as notas a leste de X1; X4 fica a oeste, atrás de X1: para X4 receber notas, a
    // base de X1 teria de sair da própria região
    const eqs = [eq("X1", BASE), eq("X4", ponto(BASE, 15, 180))];
    const ps = Array.from({ length: 30 }, (_, i) =>
      nota(`m${i}`, ponto(BASE, 5 + rnd() * 20, -60 + rnd() * 120)),
    );
    const r = rodar(ps, eqs, CFG, "prioridade");
    expect(r.particao.desvioMax).toBeGreaterThan(0.15);
    expect(r.particao.avisos.join(" ")).toMatch(/Carga fora da tolerância/);
    expect(r.conflitos).toEqual([]);
    const m = medirPlano({
      rotas: r.rotas,
      equipes: eqs,
      porId: new Map(ps.map((p) => [p.id, p])),
      retornar: false,
      dist: distTeste,
    });
    expect(m.cruzamentosEntreEquipes).toBe(0);
  });

  it("demanda concentrada: o equilíbrio desloca a fronteira sem tirar a base da própria região", () => {
    const sem = particionar({
      visitas: concentrada,
      equipes: equipes.slice(0, 2),
      cfg: { ...CFG, toleranciaCargaPct: 1e9 }, // sem equilíbrio = base mais próxima
      dist: distTeste,
    });
    const com = particionar({
      visitas: concentrada,
      equipes: equipes.slice(0, 2),
      cfg: CFG,
      dist: distTeste,
    });
    expect(com.desvioMax).toBeLessThan(sem.desvioMax);
    expect(com.desvioMax).toBeLessThanOrEqual(0.15 + 1e-9);
    const r = rodar(concentrada, equipes.slice(0, 2), CFG, "otimizado");
    verificar(r, concentrada, equipes.slice(0, 2), CFG, { cargaNasRotas: true });
  });

  it("mistura: base com duas equipes + base com uma (potência + setores)", () => {
    const eqs = [eq("A1", bases[0]!), eq("A2", bases[0]!), eq("B", bases[1]!)];
    const r = rodar(espalhadas, eqs, CFG, "prioridade");
    verificar(r, espalhadas, eqs, CFG, { cargaNasRotas: true });
    expect(r.particao.metodo).toBe("potencia_setores");
  });
});

describe("raio máximo (90 km)", () => {
  it("nota além de 90 km de todas as bases: sem equipe, com o motivo e a base mais próxima", () => {
    const eqs = [eq("A", BASE), eq("B", BASE), eq("C", ponto(BASE, 30, 0))];
    const ps = [
      ...Array.from({ length: 12 }, (_, i) => nota(`n${i}`, ponto(BASE, 5 + i, i * 30))),
      nota("longe", ponto(BASE, 150, 180)),
    ];
    for (const p of PERFIS) {
      const r = rodar(ps, eqs, CFG, p.id);
      verificar(r, ps, eqs, CFG);
      const n = r.naoAtendidas.find((x) => x.idEquipamento === "longe");
      expect(n?.motivo).toBe("Fora do raio de todas as equipes");
      expect(n?.detalhes?.[0]).toMatch(/Base mais próxima: A a 1\d\d\.\d km \(máximo 90 km\)/);
    }
  });

  it("nota na região de quem não alcança: a fronteira da vizinha que alcança é ampliada", () => {
    // A só vai até 10 km (planilha); a nota a 15 km de A fica mais perto de A do que de B
    const A = eq("A", BASE, { raioMaxKm: 10 });
    const B = eq("B", ponto(BASE, 40, 0));
    const ps = [
      ...Array.from({ length: 6 }, (_, i) => nota(`a${i}`, ponto(BASE, 3 + i, 120 + i * 20))),
      ...Array.from({ length: 6 }, (_, i) => nota(`b${i}`, ponto(B.base, 3 + i, i * 30))),
      nota("x", ponto(BASE, 15, 0)),
    ];
    for (const p of PERFIS) {
      const r = rodar(ps, [A, B], { ...CFG, toleranciaCargaPct: 100 }, p.id);
      verificar(r, ps, [A, B], { ...CFG, toleranciaCargaPct: 100 });
      expect(r.rotas["B"]).toContain("x");
    }
  });
});

describe("limites rígidos continuam valendo", () => {
  it("o que não cabe na jornada da equipe da região só vai para outra equipe se não cruzar; o resto fica com o motivo", () => {
    const eqs = [eq("A", BASE, { jornadaHoras: 1 }), eq("B", ponto(BASE, 30, 0))];
    const ps = Array.from({ length: 10 }, (_, i) =>
      nota(`n${i}`, ponto(BASE, 2 + i * 0.5, 180 + i * 5)),
    );
    // sem equilíbrio (tolerância enorme): a região de A é o entorno da própria base
    const cfg = { ...CFG, toleranciaCargaPct: 1e9 };
    const r = rodar(ps, eqs, cfg, "prioridade");
    verificar(r, ps, eqs, cfg);
    // B (30 km a leste) recebe o excedente de A sem passar por cima da rota de A
    expect(r.rotas["B"]!.length).toBeGreaterThan(0);
    expect(r.naoAtendidas.every((n) => n.motivo === "Jornada")).toBe(true);
  });
});
