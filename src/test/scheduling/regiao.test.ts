import { describe, expect, it, vi } from "vitest";
import type { Parada } from "@/lib/domain/types";
import {
  aplicarEdicaoRegiao,
  edicaoInicial,
  roteirizarRegiao,
  type PropostaRegiao,
} from "@/lib/scheduling/roteirizarRegiao";
import { cfgTeste, distTeste, equipe, parada } from "../helpers/fabricas";

const norte = equipe("Norte", 1, 0);
const sul = equipe("Sul", -1, 0);
const mapa = (ps: Parada[]) => new Map(ps.map((p) => [p.id, p]));

describe("roteirizar região marcada no mapa", () => {
  it("vai para as equipes mais próximas, sem o planejador escolher", () => {
    const ps = [parada("n1", 1.01, 0), parada("n2", 1.02, 0), parada("s1", -1.01, 0)];
    const r = roteirizarRegiao({
      selecionadas: ps,
      equipes: [norte, sul],
      rotasAtuais: {},
      paradasPorId: mapa(ps),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect([...r.rotas["Norte"]!].sort()).toEqual(["n1", "n2"]);
    expect(r.rotas["Sul"]).toEqual(["s1"]);
  });

  it("a ordem de visita é o menor trajeto (sem zigue-zague por prioridade)", () => {
    const ps = [
      parada("P4perto", 1.005, 0, { prioridade: 4 }),
      parada("P2", 1.02, 0, { prioridade: 2 }),
      parada("P1longe", 1.04, 0, { prioridade: 1 }),
    ];
    const r = roteirizarRegiao({
      selecionadas: ps,
      equipes: [norte],
      rotasAtuais: {},
      paradasPorId: mapa(ps),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect(r.rotas["Norte"]).toEqual(["P4perto", "P2", "P1longe"]);
  });

  it("a prioridade decide quem entra quando falta capacidade", () => {
    const ps = [
      parada("P4perto", 1.005, 0, { prioridade: 4 }),
      parada("P2", 1.02, 0, { prioridade: 2 }),
      parada("P1longe", 1.04, 0, { prioridade: 1 }),
    ];
    const r = roteirizarRegiao({
      selecionadas: ps,
      equipes: [{ ...norte, maxServicos: 2 }],
      rotasAtuais: {},
      paradasPorId: mapa(ps),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect(r.rotas["Norte"]).toEqual(["P2", "P1longe"]);
    expect(r.naoAtendidas).toEqual([
      expect.objectContaining({ idEquipamento: "P4perto", motivo: "Limite de serviços" }),
    ]);
  });

  it("respeita a jornada: o menos prioritário fica sem atribuição, com o motivo", () => {
    const ps = [
      parada("P1", 1.01, 0, { prioridade: 1, tempoMin: 200 }),
      parada("P2", 1.011, 0, { prioridade: 2, tempoMin: 200 }),
      parada("P3", 1.012, 0, { prioridade: 3, tempoMin: 200 }),
    ];
    const r = roteirizarRegiao({
      selecionadas: ps,
      equipes: [norte],
      rotasAtuais: {},
      paradasPorId: mapa(ps),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect(r.rotas["Norte"]).toEqual(["P1", "P2"]);
    expect(r.naoAtendidas).toEqual([
      expect.objectContaining({ idEquipamento: "P3", motivo: "Jornada" }),
    ]);
  });

  it("não desfaz o que já estava roteirizado e usa só o tempo que sobra", () => {
    const existente = parada("Existente", 1.03, 0, { prioridade: 4, tempoMin: 300 });
    const novos = [
      parada("Novo1", 1.01, 0, { prioridade: 1, tempoMin: 120 }),
      parada("Novo2", 1.011, 0, { prioridade: 2, tempoMin: 120 }),
    ];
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
    const r1 = roteirizarRegiao({
      selecionadas: ps,
      equipes: [{ ...norte, ativa: false }, sul],
      rotasAtuais: {},
      paradasPorId: mapa(ps),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect(r1.equipesUsadas.map((e) => e.id)).toEqual(["Sul"]);
    const r2 = roteirizarRegiao({
      selecionadas: ps,
      equipes: [
        { ...norte, ativa: false },
        { ...sul, ativa: false },
      ],
      rotasAtuais: {},
      paradasPorId: mapa(ps),
      cfg: cfgTeste,
      dist: distTeste,
    });
    expect(r2.equipesUsadas).toHaveLength(2);
  });
});

describe("prévia da seleção: escolher, reordenar e incluir", () => {
  // A já tinha "x"; a seleção trouxe y e z para A; w não coube (jornada)
  const proposta: PropostaRegiao = {
    rotas: { A: ["y", "x", "z"] },
    novas: ["y", "z", "w"],
    naoAtendidas: [{ idEquipamento: "w", motivo: "Jornada" }],
    jaRoteirizadas: ["x"],
  };

  it("começa com a ordem proposta e todas as novas que couberam marcadas", () => {
    const ed = edicaoInicial(proposta);
    expect(ed.ordem).toEqual({ A: ["y", "x", "z"] });
    expect([...ed.incluidas].sort()).toEqual(["y", "z"]);
    expect(aplicarEdicaoRegiao(proposta, ed).rotas).toEqual({ A: ["y", "x", "z"] });
  });

  it("desmarcar tira só a nova; reordenar vale para a rota toda; a que não cabia pode entrar", () => {
    const ed = {
      ordem: { A: ["x", "z", "y"], B: ["v", "w"] },
      incluidas: new Set(["z", "w"]),
    };
    const r = aplicarEdicaoRegiao(proposta, ed);
    expect(r.rotas).toEqual({ A: ["x", "z"], B: ["v", "w"] }); // y desmarcada; x e v ficam
    expect(r.incluidas.sort()).toEqual(["w", "z"]);
    expect(r.naoAtendidas).toEqual([]); // w foi incluída à mão
  });

  it("incluir aplica só as equipes editadas e não mexe no resto do roteiro", async () => {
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
    useAppStore.setState({
      rotas: { A: ["x"], C: ["k"] },
      naoAtendidas: [
        { idEquipamento: "z", motivo: "Jornada" },
        { idEquipamento: "q", motivo: "Limite de KM" },
      ],
      selecao: ["y", "z", "w"],
      propostaRegiao: proposta,
    });
    const st = () => useAppStore.getState();
    const r = aplicarEdicaoRegiao(proposta, {
      ordem: { A: ["z", "x", "y"] },
      incluidas: new Set(["z", "y"]),
    });
    st().incluirRegiao(r.rotas, r.naoAtendidas, proposta.novas);
    expect(st().rotas).toEqual({ A: ["z", "x", "y"], C: ["k"] });
    // z entrou (sai das não atendidas); w segue não atendida; q (fora da seleção) fica
    expect(
      st()
        .naoAtendidas.map((n) => n.idEquipamento)
        .sort(),
    ).toEqual(["q", "w"]);
    expect(st().propostaRegiao).toBeNull();
    expect(st().selecao).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe("prévia do roteiro no mapa: confirmar ou descartar", () => {
  it("gerar abre a prévia; descartar volta ao anterior; confirmar mantém", async () => {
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
    const inicial = {
      rotas: { A: ["x"] },
      naoAtendidas: [{ idEquipamento: "z", motivo: "Jornada" as const }],
      travadas: { x: true },
    };
    useAppStore.setState({ ...inicial, previa: null });
    const st = () => useAppStore.getState();
    const opcao = (rotas: Record<string, string[]>) => ({
      rotas,
      naoAtendidas: [],
      criterio: "prioridade",
    });

    st().aplicarComparacao(opcao({ A: ["x", "y"] }), opcao({ A: ["x"] }));
    expect(st().rotas).toEqual({ A: ["x", "y"] });
    expect(st().previa?.origem).toBe("automatica");
    // segunda geração/seleção durante a prévia mantém o "antes" original
    st().incluirRegiao({ B: ["w"] }, [], ["w"]);
    expect(st().rotas).toEqual({ A: ["x", "y"], B: ["w"] });
    st().descartarPrevia();
    expect(st().rotas).toEqual(inicial.rotas);
    expect(st().naoAtendidas).toEqual(inicial.naoAtendidas);
    expect(st().previa).toBeNull();

    st().aplicarComparacao(opcao({ A: ["x", "y"] }), opcao({ A: ["x"] }));
    st().confirmarPrevia();
    expect(st().rotas).toEqual({ A: ["x", "y"] });
    expect(st().previa).toBeNull();
    vi.unstubAllGlobals();
  });
});
