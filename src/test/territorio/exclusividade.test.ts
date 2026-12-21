import { describe, expect, it } from "vitest";
import type { Localidade, Parada } from "@/lib/domain/types";
import { programar } from "@/lib/scheduling";
import { replanejarDia } from "@/lib/scheduling/replanejamento";
import {
  aplicarExclusividade,
  equipesSemNota,
  territorioDaVisita,
} from "@/lib/scheduling/territorio";
import { cfgTeste, distTeste, equipe, h, parada } from "../helpers/fabricas";

const cid = (codigo: string, nome = codigo): Localidade => ({ codigo, nome });
const em = (
  id: string,
  lat: number,
  lng: number,
  cidade: string,
  bairro?: string,
  over: Partial<Parada> = {},
) =>
  parada(id, lat, lng, {
    cidade: cid(cidade),
    ...(bairro ? { bairro: { codigo: "", nome: bairro } } : {}),
    ...over,
  });

/** Equipe de quem atende cada visita. */
function donos(rotas: Record<string, string[]>) {
  const m = new Map<string, string>();
  for (const [eq, ids] of Object.entries(rotas)) for (const id of ids) m.set(id, eq);
  return m;
}

/** Nenhuma cidade/bairro com duas equipes. */
function semRepeticao(rotas: Record<string, string[]>, ps: Parada[], cfg = cfgTeste) {
  const por = new Map(ps.map((p) => [p.id, p]));
  const lugar = new Map<string, Set<string>>();
  for (const [eq, ids] of Object.entries(rotas))
    for (const id of ids) {
      const t = territorioDaVisita(por.get(id)!, cfg)!;
      const s = lugar.get(t) ?? new Set();
      s.add(eq);
      lugar.set(t, s);
    }
  return [...lugar.values()].every((s) => s.size <= 1);
}

describe("chave de cidade/bairro", () => {
  it("cidade inteira por padrão; por bairro só nas cidades marcadas", () => {
    const p = em("X", 0, 0, "4314902", "Centro");
    expect(territorioDaVisita(p, {})).toBe("c:4314902");
    expect(territorioDaVisita(p, { cidadesPorBairro: ["4314902"] })).toBe("c:4314902|b:centro");
    expect(
      territorioDaVisita(
        { ...p, cidade: cid("4314902", "Porto Alegre") },
        { cidadesPorBairro: ["porto alegre"] },
      ),
    ).toBe("c:4314902|b:centro");
    expect(territorioDaVisita(parada("Y", 0), {})).toBeNull();
  });
});

describe("exclusividade no motor", () => {
  // Duas bases; a cidade C fica no meio e seria dividida pela fronteira das regiões.
  const equipes = [equipe("A", 0, 0), equipe("B", 0, 0.2)];
  const paradas = [
    em("A1", 0, 0.02, "CA"),
    em("C1", 0, 0.095, "C", undefined, { prioridade: 1 }),
    em("C2", 0, 0.105, "C"),
    em("C3", 0.005, 0.098, "C"),
    em("B1", 0, 0.18, "CB"),
  ];

  for (const perfilId of ["prioridade", "otimizado"]) {
    it(`a cidade inteira fica com uma só equipe (${perfilId})`, () => {
      const cfg = { ...cfgTeste, perfilId };
      const r = programar({ paradas, equipes, fixas: {}, cfg, dist: distTeste });
      const d = donos(r.rotas);
      expect(new Set(["C1", "C2", "C3"].map((id) => d.get(id))).size).toBe(1);
      expect(semRepeticao(r.rotas, paradas, cfg)).toBe(true);
      expect(r.donosTerritorio.get("c:C")).toBe(d.get("C1"));
    });
  }

  it("cidade marcada por bairro: equipes diferentes em bairros diferentes, nunca no mesmo", () => {
    const cfg = { ...cfgTeste, cidadesPorBairro: ["C"] };
    const ps = [
      em("C1", 0, 0.03, "C", "Norte"),
      em("C2", 0, 0.04, "C", "Norte"),
      em("C3", 0, 0.16, "C", "Sul"),
      em("C4", 0, 0.17, "C", "Sul"),
    ];
    const r = programar({ paradas: ps, equipes, fixas: {}, cfg, dist: distTeste });
    const d = donos(r.rotas);
    expect(d.get("C1")).toBe(d.get("C2"));
    expect(d.get("C3")).toBe(d.get("C4"));
    expect(d.get("C1")).not.toBe(d.get("C3"));
    expect(semRepeticao(r.rotas, ps, cfg)).toBe(true);
  });

  it("se a dona não comporta a nota, ela fica sem atender (outra equipe não entra)", () => {
    const eqs = [equipe("A", 0, 0, { maxServicos: 1 }), equipe("B", 0, 0.2)];
    const ps = [em("C1", 0, 0.01, "C", undefined, { prioridade: 1 }), em("C2", 0, 0.19, "C")];
    const r = programar({ paradas: ps, equipes: eqs, fixas: {}, cfg: cfgTeste, dist: distTeste });
    expect(semRepeticao(r.rotas, ps)).toBe(true);
    const atendidas = Object.values(r.rotas).flat();
    expect(atendidas).toHaveLength(1);
    expect(r.naoAtendidas).toHaveLength(1);
  });

  it("desligada, volta ao comportamento anterior", () => {
    const cfg = { ...cfgTeste, exclusividadeTerritorio: false };
    const r = programar({ paradas, equipes, fixas: {}, cfg, dist: distTeste });
    expect(r.donosTerritorio.size).toBe(0);
  });

  it("avisa a equipe que ficou sem nota", () => {
    const ps = [em("C1", 0, 0.05, "C"), em("C2", 0, 0.15, "C")];
    const r = programar({ paradas: ps, equipes, fixas: {}, cfg: cfgTeste, dist: distTeste });
    expect(r.equipesSemNota).toHaveLength(1);
  });

  it("cidade reservada no dia por outra equipe bloqueia a nota", () => {
    const r = programar({
      paradas: [em("C1", 0, 0.01, "C")],
      equipes: [equipe("A", 0, 0)],
      fixas: {},
      cfg: cfgTeste,
      dist: distTeste,
      reservadosTerritorio: new Map([["c:C", "Z"]]),
    });
    expect(r.rotas["A"]).toEqual([]);
    expect(r.naoAtendidas[0]?.motivo).toBe("Cidade/bairro de outra equipe");
  });
});

describe("conferência final", () => {
  it("tira a nota livre da equipe que não é dona e mantém travadas", () => {
    const ps = [em("C1", 0, 0, "C"), em("C2", 0, 0, "C"), em("C3", 0, 0, "C")];
    const paradas = new Map(ps.map((p) => [p.id, p]));
    const r = aplicarExclusividade({
      rotas: { A: ["C1", "C2"], B: ["C3"] },
      naoAtendidas: [],
      paradas,
      travadas: new Set(),
      cfg: cfgTeste,
    });
    expect(r.rotas).toEqual({ A: ["C1", "C2"], B: [] });
    expect(r.naoAtendidas[0]).toMatchObject({
      idEquipamento: "C3",
      motivo: "Cidade/bairro de outra equipe",
    });
    const t = aplicarExclusividade({
      rotas: { A: ["C1"], B: ["C3"] },
      naoAtendidas: [],
      paradas,
      travadas: new Set(["C1", "C3"]),
      cfg: cfgTeste,
    });
    expect(t.rotas).toEqual({ A: ["C1"], B: ["C3"] });
    expect(t.conflitos).toHaveLength(1);
  });

  it("mensagem da equipe sem nota cita a exclusividade", () => {
    const r = equipesSemNota(
      { A: ["x"], B: [] },
      [equipe("A"), equipe("B")],
      [{ idEquipamento: "y", motivo: "Cidade/bairro de outra equipe" }],
    );
    expect(r).toHaveLength(1);
    expect(r[0]!.mensagem).toMatch(/exclusividade/);
  });
});

describe("replanejar durante o dia", () => {
  it("mantém o que já foi feito, recomeça de onde a equipe está e respeita as cidades do dia", () => {
    const equipes = [equipe("A", 0, 0), equipe("B", 0, 0.2)];
    const ps = [
      em("A1", 0, 0.01, "CA"),
      em("A2", 0, 0.02, "CA"),
      em("C1", 0, 0.12, "C"),
      em("B1", 0, 0.18, "CB"),
    ];
    const paradas = new Map(ps.map((p) => [p.id, p]));
    const r = replanejarDia({
      rotas: { A: ["A1", "A2"], B: ["B1", "C1"] },
      paradas,
      equipes,
      agoraMin: h("08:05"),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect(r.feitas["A"]).toEqual(["A1"]);
    expect(r.feitas["B"]).toEqual(["B1"]);
    expect(r.rotas["A"]![0]).toBe("A1");
    expect(r.rotas["B"]![0]).toBe("B1");
    expect(Object.values(r.rotas).flat().sort()).toEqual(["A1", "A2", "B1", "C1"]);
    expect(semRepeticao(r.rotas, ps)).toBe(true);
  });

  it("com concluídas informadas, usa só elas", () => {
    const ps = [em("A1", 0, 0.01, "CA"), em("A2", 0, 0.02, "CA")];
    const r = replanejarDia({
      rotas: { A: ["A1", "A2"] },
      paradas: new Map(ps.map((p) => [p.id, p])),
      equipes: [equipe("A")],
      agoraMin: h("12:00"),
      concluidas: new Set(),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect(r.feitas["A"]).toEqual([]);
    expect(r.rotas["A"]!.sort()).toEqual(["A1", "A2"]);
  });
});
