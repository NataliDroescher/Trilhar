import { describe, expect, it } from "vitest";
import type { Parada } from "@/lib/domain/types";
import type { ClimaFn } from "@/lib/scheduling/contexto";
import { diasDoHorizonte, programarHorizonte } from "@/lib/scheduling/horizonte";
import { REQUISITOS_VAZIOS, type CondicaoClimatica } from "@/lib/scheduling/modelo";
import { cfgTeste, distTeste, equipe, parada } from "../helpers/fabricas";

/** Previsão com a mesma chance de chuva em todas as horas e lugares. */
const climaComChance =
  (prob: number): ClimaFn =>
  (_l, ini, fim) => {
    const horas: CondicaoClimatica[] = [];
    for (let m = Math.floor(ini / 60) * 60; m < Math.max(fim, ini + 1); m += 60)
      horas.push({
        inicioMin: m,
        chuvaMmH: prob > 30 ? 2 : 0,
        ventoKmh: 5,
        rajadaKmh: 10,
        tempestade: false,
        tempC: 22,
        probChuvaPct: prob,
      });
    return horas;
  };

const termografia = (id: string, lat: number, over: Partial<Parada> = {}) =>
  parada(id, lat, 0, {
    ...over,
    requisitos: { ...REQUISITOS_VAZIOS, clima: { probChuvaMaxPct: 30 } },
  });

const cfg = { ...cfgTeste, perfilId: "prioridade" };

describe("horizonte de vários dias", () => {
  it("pula sábado e domingo por padrão", () => {
    // 2026-12-24 é quinta-feira
    expect(diasDoHorizonte("2026-12-24", 4)).toEqual([
      "2026-12-24",
      "2026-12-25",
      "2026-12-28",
      "2026-12-29",
    ]);
    expect(diasDoHorizonte("2026-12-25", 2, { sabado: true })).toEqual([
      "2026-12-25",
      "2026-12-26",
    ]);
  });

  it("o que não cabe num dia vai para o seguinte, pela prioridade", () => {
    const paradas = [
      parada("P4a", 0.01, 0, { prioridade: 4 }),
      parada("P1", 0.02, 0, { prioridade: 1 }),
      parada("P4b", 0.03, 0, { prioridade: 4 }),
      parada("P2", 0.04, 0, { prioridade: 2 }),
      parada("P3", 0.05, 0, { prioridade: 3 }),
    ];
    const r = programarHorizonte({
      paradas,
      equipes: [equipe("A", 0, 0, { maxServicos: 2 })],
      cfg,
      dist: distTeste,
      dias: ["2026-12-22", "2026-12-23", "2026-12-24"],
    });
    expect(r.dias).toHaveLength(3);
    expect(new Set(r.dias[0]!.rotas["A"])).toEqual(new Set(["P1", "P2"]));
    expect(r.dias[1]!.rotas["A"]).toContain("P3");
    expect(r.diaDaNota.size).toBe(5);
    expect(r.naoAtendidas).toEqual([]);
  });

  it("nota barrada pelo clima vai sozinha para o próximo dia bom", () => {
    const chuva: Record<string, number> = { "2026-12-22": 80, "2026-12-23": 10, "2026-12-24": 0 };
    const r = programarHorizonte({
      paradas: [termografia("T", 0.01, { prioridade: 3 }), parada("U", 0.02, 0, { prioridade: 1 })],
      equipes: [equipe("A", 0, 0, { maxServicos: 2 })],
      cfg,
      dist: distTeste,
      dias: Object.keys(chuva),
      climaDoDia: (d) => climaComChance(chuva[d]!),
    });
    // dia 1: chove (só U sai); dia 2: 10% de chance, tempo bom para T
    expect(r.dias[0]!.rotas["A"]).toEqual(["U"]);
    expect(r.dias[0]!.naoAtendidas.find((n) => n.idEquipamento === "T")?.motivo).toBe(
      "Restrição climática",
    );
    expect(r.dias[1]!.rotas["A"]).toEqual(["T"]);
    expect(r.remarcadas).toEqual([{ visitaId: "T", de: "2026-12-22", para: "2026-12-23" }]);
  });

  it("a remarcada não passa na frente de nota mais urgente no dia bom", () => {
    const chuva: Record<string, number> = { "2026-12-22": 80, "2026-12-23": 0, "2026-12-24": 0 };
    const r = programarHorizonte({
      paradas: [
        termografia("T", 0.01, { prioridade: 3 }),
        parada("U", 0.02, 0, { prioridade: 1 }),
        parada("V", 0.03, 0, { prioridade: 2 }),
      ],
      equipes: [equipe("A", 0, 0, { maxServicos: 1 })],
      cfg,
      dist: distTeste,
      dias: Object.keys(chuva),
      climaDoDia: (d) => climaComChance(chuva[d]!),
    });
    expect(r.dias.map((d) => d.rotas["A"])).toEqual([["U"], ["V"], ["T"]]);
    expect(r.remarcadas).toEqual([{ visitaId: "T", de: "2026-12-22", para: "2026-12-24" }]);
  });

  it("nota barrada em todos os dias fica sem atender, com o motivo", () => {
    const r = programarHorizonte({
      paradas: [termografia("T", 0.01)],
      equipes: [equipe("A")],
      cfg,
      dist: distTeste,
      dias: ["2026-12-22", "2026-12-23"],
      climaDoDia: () => climaComChance(90),
    });
    expect(r.naoAtendidas.map((n) => n.motivo)).toEqual(["Restrição climática"]);
    expect(r.remarcadas).toEqual([{ visitaId: "T", de: "2026-12-22", para: null }]);
  });

  it("equipes de folga não saem no dia", () => {
    const r = programarHorizonte({
      paradas: [parada("X", 0.01)],
      equipes: [equipe("A")],
      cfg,
      dist: distTeste,
      dias: ["2026-12-22", "2026-12-23"],
      equipesDoDia: (d, eqs) => (d === "2026-12-22" ? [] : eqs),
    });
    expect(r.diaDaNota.get("X")).toBe("2026-12-23");
  });
});
