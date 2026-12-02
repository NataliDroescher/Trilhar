import { describe, expect, it, vi } from "vitest";
import type { Configuracao } from "@/lib/domain/types";
import { programar } from "@/lib/scheduling";
import { ordenarEstrito } from "@/lib/scheduling/ordemEstrita";
import { cfgTeste, distTeste, equipe, parada } from "../helpers/fabricas";

const estrita: Configuracao = { ...cfgTeste, perfilId: "prioridade", ordemEstritaPrioridade: true };

describe("ordem estrita por prioridade", () => {
  it("todas as P1 antes das P2, e menor trajeto dentro de cada prioridade", () => {
    const ps = [
      parada("P2perto", 0.005, 0, { prioridade: 2 }),
      parada("P1longe", 0.05, 0, { prioridade: 1 }),
      parada("P1perto", 0.01, 0, { prioridade: 1 }),
      parada("P3", 0.002, 0, { prioridade: 3 }),
    ];
    expect(ordenarEstrito({ lat: 0, lng: 0 }, ps, distTeste, false).map((p) => p.id)).toEqual([
      "P1perto",
      "P1longe",
      "P2perto",
      "P3",
    ]);
  });

  it("no roteiro, P1 é sempre a primeira parada mesmo longe (o perfil comum colocaria depois)", () => {
    const ps = [
      parada("Baixa", 0.01, 0, { prioridade: 4 }),
      parada("Urgente", 0.2, 0, { prioridade: 1 }),
    ];
    const comum = programar({
      paradas: ps,
      equipes: [equipe("A")],
      fixas: {},
      cfg: { ...cfgTeste, perfilId: "prioridade" },
      dist: distTeste,
    });
    expect(comum.rotas["A"]).toEqual(["Baixa", "Urgente"]);
    const r = programar({
      paradas: ps,
      equipes: [equipe("A")],
      fixas: {},
      cfg: estrita,
      dist: distTeste,
    });
    expect(r.rotas["A"]).toEqual(["Urgente", "Baixa"]);
  });

  it("nunca passa da jornada: o que não cabe na ordem estrita sai (a menos prioritária) com o motivo", () => {
    // P1 longe primeiro custa mais deslocamento; não cabem as três na jornada de 3 h
    const ps = [
      parada("P1", 0.3, 0, { prioridade: 1, tempoMin: 60 }),
      parada("P4a", 0.01, 0, { prioridade: 4, tempoMin: 50 }),
      parada("P4b", 0.012, 0, { prioridade: 4, tempoMin: 50 }),
    ];
    const r = programar({
      paradas: ps,
      equipes: [equipe("A", 0, 0, { jornadaHoras: 3 })],
      fixas: {},
      cfg: estrita,
      dist: distTeste,
    });
    expect(r.rotas["A"]![0]).toBe("P1");
    expect(r.naoAtendidas.map((n) => n.motivo)).toContain("Jornada");
    expect(r.naoAtendidas.every((n) => n.idEquipamento.startsWith("P4"))).toBe(true);
  });

  it("o que saiu de uma equipe é reencaixado em outra que tenha folga", () => {
    // B sai de fora da reta das notas: o reencaixe em A não pode passar por cima da rota de B
    const ps = [
      parada("P1", 0.3, 0.01, { prioridade: 1, tempoMin: 60 }),
      parada("P4a", 0.01, 0, { prioridade: 4, tempoMin: 50 }),
      parada("P4b", 0.012, 0, { prioridade: 4, tempoMin: 50 }),
    ];
    const r = programar({
      paradas: ps,
      equipes: [
        equipe("A", 0, 0, { jornadaHoras: 3 }),
        equipe("B", 0.011, 0.01, { jornadaHoras: 3 }),
      ],
      fixas: {},
      cfg: estrita,
      dist: distTeste,
    });
    expect(r.naoAtendidas).toEqual([]);
    expect(Object.values(r.rotas).flat().sort()).toEqual(["P1", "P4a", "P4b"]);
  });
});

describe("atribuição manual fora dos limites", () => {
  it("deixa atribuir, mas avisa", async () => {
    const aviso = vi.fn();
    vi.doMock("sonner", () => ({
      toast: Object.assign(vi.fn(), { warning: aviso, success: vi.fn(), error: vi.fn() }),
    }));
    const mem = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
      key: () => null,
      length: 0,
    });
    vi.resetModules();
    const { useAppStore } = await import("@/store/useAppStore");
    const ps = [
      parada("X1", 0.01, 0, { tempoMin: 200 }),
      parada("X2", 0.011, 0, { tempoMin: 200 }),
    ];
    useAppStore.setState({
      dataset: {
        paradas: ps,
        equipesFonte: [],
        executadas: [],
        tiposServico: [],
        carregadoEm: new Date(),
      },
      equipes: [equipe("A", 0, 0, { jornadaHoras: 5 })],
      rotas: {},
      travadas: {},
    });
    useAppStore.getState().atribuir(["X1", "X2"], "A");
    expect(useAppStore.getState().rotas["A"]).toHaveLength(2);
    expect(aviso).toHaveBeenCalledTimes(1);
    expect(aviso.mock.calls[0]![0]).toBe("A: atribuição fora dos limites");
    expect(String((aviso.mock.calls[0]![1] as { description: string }).description)).toMatch(
      /passa da jornada/,
    );
    vi.doUnmock("sonner");
    vi.unstubAllGlobals();
  });
});
