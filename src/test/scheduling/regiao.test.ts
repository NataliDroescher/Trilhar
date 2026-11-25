import { describe, expect, it, vi } from "vitest";
import type { Parada } from "@/lib/domain/types";
import { roteirizarRegiao } from "@/lib/scheduling/roteirizarRegiao";
import { cfgTeste, distTeste, equipe, parada } from "../helpers/fabricas";

const norte = equipe("Norte", 1, 0);
const sul = equipe("Sul", -1, 0);
const mapa = (ps: Parada[]) => new Map(ps.map((p) => [p.id, p]));

describe("roteirizar região marcada no mapa", () => {
  it("vai para as equipes mais próximas, sem o planejador escolher", () => {
    const ps = [parada("n1", 1.01, 0), parada("n2", 1.02, 0), parada("s1", -1.01, 0)];
    const r = roteirizarRegiao({ selecionadas: ps, equipes: [norte, sul], rotasAtuais: {}, paradasPorId: mapa(ps), cfg: cfgTeste, dist: distTeste });
    expect([...r.rotas["Norte"]!].sort()).toEqual(["n1", "n2"]);
    expect(r.rotas["Sul"]).toEqual(["s1"]);
  });

  it("da maior para a menor prioridade: P1 sempre primeiro, mesmo mais longe", () => {
    const ps = [parada("P4perto", 1.005, 0, { prioridade: 4 }), parada("P2", 1.02, 0, { prioridade: 2 }), parada("P1longe", 1.04, 0, { prioridade: 1 })];
    const r = roteirizarRegiao({ selecionadas: ps, equipes: [norte], rotasAtuais: {}, paradasPorId: mapa(ps), cfg: cfgTeste, dist: distTeste });
    expect(r.rotas["Norte"]).toEqual(["P1longe", "P2", "P4perto"]);
  });

  it("respeita a jornada: o menos prioritário fica sem atribuição, com o motivo", () => {
    const ps = [
      parada("P1", 1.01, 0, { prioridade: 1, tempoMin: 200 }),
      parada("P2", 1.011, 0, { prioridade: 2, tempoMin: 200 }),
      parada("P3", 1.012, 0, { prioridade: 3, tempoMin: 200 }),
    ];
    const r = roteirizarRegiao({ selecionadas: ps, equipes: [norte], rotasAtuais: {}, paradasPorId: mapa(ps), cfg: cfgTeste, dist: distTeste });
    expect(r.rotas["Norte"]).toEqual(["P1", "P2"]);
    expect(r.naoAtendidas).toEqual([expect.objectContaining({ idEquipamento: "P3", motivo: "Jornada" })]);
  });

  it("não desfaz o que já estava roteirizado e usa só o tempo que sobra", () => {
    const existente = parada("Existente", 1.03, 0, { prioridade: 4, tempoMin: 300 });
    const novos = [parada("Novo1", 1.01, 0, { prioridade: 1, tempoMin: 120 }), parada("Novo2", 1.011, 0, { prioridade: 2, tempoMin: 120 })];
    const r = roteirizarRegiao({
      selecionadas: [...novos, existente],
      equipes: [norte],
      rotasAtuais: { Norte: ["Existente"] },
      paradasPorId: mapa([...novos, existente]),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect(r.rotas["Norte"]).toContain("Existente");
    expect(r.jaRoteirizadas).toEqual(["Existente"]);
    expect(r.distribuidas).toEqual(["Novo1", "Novo2"]);
    // 300 + 120 cabe em 480; o segundo novo não
    expect(r.rotas["Norte"]).toContain("Novo1");
    expect(r.naoAtendidas.map((n) => n.idEquipamento)).toEqual(["Novo2"]);
    // ordem estrita também com o que já existia: P1 antes da P4 existente
    expect(r.rotas["Norte"]!.indexOf("Novo1")).toBeLessThan(r.rotas["Norte"]!.indexOf("Existente"));
  });

  it("usa as equipes ativas; sem nenhuma ativa, usa todas", () => {
    const ps = [parada("x", 1.01, 0)];
    const r1 = roteirizarRegiao({ selecionadas: ps, equipes: [{ ...norte, ativa: false }, sul], rotasAtuais: {}, paradasPorId: mapa(ps), cfg: cfgTeste, dist: distTeste });
    expect(r1.equipesUsadas.map((e) => e.id)).toEqual(["Sul"]);
    const r2 = roteirizarRegiao({ selecionadas: ps, equipes: [{ ...norte, ativa: false }, { ...sul, ativa: false }], rotasAtuais: {}, paradasPorId: mapa(ps), cfg: cfgTeste, dist: distTeste });
    expect(r2.equipesUsadas).toHaveLength(2);
  });
});

describe("prévia: confirmar ou descartar", () => {
  it("descartar volta exatamente ao plano anterior; confirmar mantém e limpa a seleção", async () => {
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
    useAppStore.setState({ rotas: { A: ["x"] }, naoAtendidas: [{ idEquipamento: "z", motivo: "Jornada" }], travadas: { x: true }, selecao: ["y", "w"] });
    const st = () => useAppStore.getState();
    st().aplicarPrevia({ A: ["x", "y"] }, [{ idEquipamento: "w", motivo: "Jornada" }], ["y", "w"]);
    expect(st().rotas).toEqual({ A: ["x", "y"] });
    expect(st().previa?.ids).toEqual(["y", "w"]);
    st().reordenar("A", ["y", "x"]); // edição durante a prévia
    st().descartarPrevia();
    expect(st().rotas).toEqual({ A: ["x"] });
    expect(st().naoAtendidas).toEqual([{ idEquipamento: "z", motivo: "Jornada" }]);
    expect(st().previa).toBeNull();

    st().aplicarPrevia({ A: ["x", "y"] }, [], ["y"]);
    st().confirmarPrevia();
    expect(st().rotas).toEqual({ A: ["x", "y"] });
    expect(st().previa).toBeNull();
    expect(st().selecao).toEqual([]);
    vi.unstubAllGlobals();
  });
});
