import { describe, expect, it } from "vitest";
import { CONFIG_PADRAO, type Configuracao, type Equipe, type Parada } from "@/lib/domain/types";
import { provedorLinhaReta } from "@/lib/routing/distance";
import { programar, resolverPerfil } from "@/lib/scheduling";
import { REQUISITOS_VAZIOS } from "@/lib/scheduling/modelo";
import { criarContexto, criarRecurso } from "@/lib/scheduling/contexto";
import {
  calcularLiberacao,
  verificarCompatibilidade,
  verificarDependencias,
  verificarRota,
} from "@/lib/scheduling/restricoes";
import { simularRota } from "@/lib/scheduling/simulacao";
import { carregarExemplo, equipesExemplo } from "../helpers/exemplo";
import { cfgTeste, distTeste, equipe, h, parada } from "../helpers/fabricas";

const otimizado: Configuracao = { ...cfgTeste, perfilId: "otimizado" };
const req = (over: Partial<typeof REQUISITOS_VAZIOS>) => ({ ...REQUISITOS_VAZIOS, ...over });
const rodar = (
  paradas: Parada[],
  equipes: Equipe[],
  cfg: Configuracao = otimizado,
  fixas: Record<string, Parada[]> = {},
) => programar({ paradas, equipes, fixas, cfg, dist: distTeste }, undefined, { tempoMaxMs: 5000 });

/** Confere, de forma independente do motor, que nenhuma restrição dura foi violada. */
function semViolacoes(
  r: ReturnType<typeof rodar>,
  paradas: Parada[],
  equipes: Equipe[],
  cfg: Configuracao,
) {
  const ctx = criarContexto(cfg, distTeste);
  const porId = new Map(paradas.map((p) => [p.id, p]));
  const simular = (lib?: Map<string, number>) =>
    equipes.map((e) => {
      const rec = criarRecurso(e, cfg);
      const visitas = (r.rotas[e.id] ?? []).map((id) => porId.get(id)!);
      for (const v of visitas) expect(verificarCompatibilidade(v, rec, ctx)).toEqual([]);
      return simularRota(rec, visitas, ctx, lib);
    });
  let sims = simular();
  for (let i = 0; i < 4; i++) sims = simular(calcularLiberacao(sims));
  for (const s of sims) expect(verificarRota(s, ctx)).toEqual([]);
  expect(verificarDependencias(sims, new Set(paradas.map((p) => p.id)))).toEqual([]);
  const atribuidas = Object.values(r.rotas).flat();
  expect(new Set(atribuidas).size).toBe(atribuidas.length);
  expect(atribuidas.length + r.naoAtendidas.length).toBe(paradas.length);
}

describe("motor otimizado: cenários", () => {
  it("só atribui a equipes com a habilidade exigida, mesmo que outra esteja mais perto", () => {
    const ps = [
      parada("ELE", 0.01, 0, {
        requisitos: req({ habilidades: [{ codigo: "ELETRICA", nivel: 3 }] }),
      }),
    ];
    const es = [
      equipe("Perto", 0.01, 0),
      equipe("Longe", 0.05, 0, { habilidades: { ELETRICA: 4 } }),
    ];
    const r = rodar(ps, es);
    expect(r.rotas["Longe"]).toEqual(["ELE"]);
    semViolacoes(r, ps, es, otimizado);
  });

  it("deixa sem atribuição com motivo e detalhe por equipe quando nenhuma equipe pode", () => {
    const ps = [
      parada("ELE", 0.01, 0, {
        requisitos: req({ habilidades: [{ codigo: "ALTA_TENSAO", nivel: 2 }] }),
      }),
      parada("OK", 0.02),
    ];
    const es = [equipe("A"), equipe("B")];
    const r = rodar(ps, es);
    expect(r.naoAtendidas).toEqual([
      {
        idEquipamento: "ELE",
        motivo: "Habilidade/certificação",
        detalhes: ["A: falta ALTA_TENSAO nível 2 (tem 0)", "B: falta ALTA_TENSAO nível 2 (tem 0)"],
      },
    ]);
    expect(Object.values(r.rotas).flat()).toEqual(["OK"]);
  });

  it("respeita a janela de horário da nota", () => {
    const ps = [
      parada("Tarde", 0.01, 0, { janela: { inicioMin: h("14:00"), fimMin: h("15:00") } }),
      parada("M1", 0.02),
      parada("M2", 0.03),
    ];
    const es = [equipe("A")];
    const r = rodar(ps, es);
    expect(r.naoAtendidas).toEqual([]);
    semViolacoes(r, ps, es, otimizado);
    const sim = simularRota(
      criarRecurso(es[0]!, otimizado),
      r.rotas["A"]!.map((id) => ps.find((p) => p.id === id)!),
      criarContexto(otimizado, distTeste),
    );
    const tarde = sim.passos.find((p) => p.visita.id === "Tarde")!;
    expect(tarde.inicioMin).toBeGreaterThanOrEqual(h("14:00"));
    expect(tarde.inicioMin).toBeLessThanOrEqual(h("15:00"));
  });

  it("janela impossível fica sem atribuição pelo motivo da janela", () => {
    const ps = [parada("Cedo", 0.5, 0, { janela: { inicioMin: h("07:00"), fimMin: h("08:10") } })]; // ~55 km, chega 09:51
    const r = rodar(ps, [equipe("A")]);
    expect(r.naoAtendidas[0]?.motivo).toBe("Janela de horário");
  });

  it("sem capacidade, atende primeiro as prioridades mais altas", () => {
    const ps = [
      parada("B1", 0.01, 0, { prioridade: 4, tempoMin: 120 }),
      parada("B2", 0.012, 0, { prioridade: 4, tempoMin: 120 }),
      parada("U1", 0.05, 0, { prioridade: 1, tempoMin: 120 }),
      parada("U2", 0.06, 0, { prioridade: 2, tempoMin: 120 }),
    ];
    const es = [equipe("A", 0, 0, { jornadaHoras: 5 })];
    const r = rodar(ps, es);
    expect([...r.rotas["A"]!].sort()).toEqual(["U1", "U2"]);
    expect(r.naoAtendidas.map((n) => n.idEquipamento).sort()).toEqual(["B1", "B2"]);
    expect(r.naoAtendidas[0]!.motivo).toBe("Jornada");
    semViolacoes(r, ps, es, otimizado);
  });

  it("prioridade mais alta é agendada mais cedo no dia", () => {
    const ps = [
      parada("Baixa", 0.01, 0, { prioridade: 4 }),
      parada("Alta", 0.012, 0, { prioridade: 1 }),
    ];
    const r = rodar(ps, [equipe("A")]);
    expect(r.rotas["A"]).toEqual(["Alta", "Baixa"]);
  });

  it("dependência: B só começa depois que A termina, mesmo em equipes diferentes", () => {
    const ps = [
      parada("A", 0.01, 0, { tempoMin: 90 }),
      parada("B", 0.5, 0, { dependeDe: ["A"] }),
      parada("C", 0.49),
    ];
    const es = [equipe("E1", 0, 0), equipe("E2", 0.5, 0)];
    const r = rodar(ps, es);
    expect(r.naoAtendidas).toEqual([]);
    semViolacoes(r, ps, es, otimizado);
  });

  it("dependência de nota que não pôde ser programada bloqueia a dependente", () => {
    const ps = [
      parada("A", 0.01, 0, { requisitos: req({ habilidades: [{ codigo: "X", nivel: 1 }] }) }),
      parada("B", 0.02, 0, { dependeDe: ["A"] }),
    ];
    const r = rodar(ps, [equipe("E1")]);
    expect(r.naoAtendidas.map((n) => [n.idEquipamento, n.motivo])).toEqual([
      ["A", "Habilidade/certificação"],
      ["B", "Dependência pendente"],
    ]);
  });

  it("mantém visitas travadas na equipe escolhida pelo planejador", () => {
    const t = parada("T", 0.5, 0);
    const ps = [parada("X", 0.01)];
    const es = [equipe("A", 0, 0), equipe("B", 0.5, 0)];
    const r = rodar(ps, es, otimizado, { A: [t] });
    expect(r.rotas["A"]).toContain("T");
  });

  it("evita equipe superqualificada em serviço simples", () => {
    const ps = [
      parada("Simples", 0.01, 0, {
        requisitos: req({ habilidades: [{ codigo: "PODA", nivel: 1 }] }),
      }),
    ];
    const es = [
      equipe("Senior", 0, 0, { habilidades: { PODA: 5 } }),
      equipe("Junior", 0.001, 0, { habilidades: { PODA: 1 } }),
    ];
    expect(rodar(ps, es).rotas["Junior"]).toEqual(["Simples"]);
  });

  it("evita hora extra quando outra equipe tem folga", () => {
    const ps = [
      parada("P1", 0.01, 0, { tempoMin: 200 }),
      parada("P2", 0.011, 0, { tempoMin: 200 }),
    ];
    const es = [
      equipe("A", 0, 0, { jornadaHoras: 6, horaExtraMaxMin: 120 }),
      equipe("B", 0.02, 0, { jornadaHoras: 6 }),
    ];
    const r = rodar(ps, es);
    expect(r.rotas["A"]).toHaveLength(1);
    expect(r.rotas["B"]).toHaveLength(1);
    expect(r.custos.horaExtra).toBe(0);
  });

  it("o equilíbrio de carga vem da divisão em regiões (tolerância configurável)", () => {
    const ps = Array.from({ length: 6 }, (_, i) => parada(`P${i}`, 0.01 + i * 0.001));
    const es = [equipe("A", 0, 0), equipe("B", 0.2, 0)];
    // sem equilíbrio (tolerância enorme): cada nota na região da base mais próxima
    const semEquilibrio = rodar(ps, es, { ...otimizado, toleranciaCargaPct: 1e9 });
    const comEquilibrio = rodar(ps, es, { ...otimizado, toleranciaCargaPct: 15 });
    expect(semEquilibrio.rotas["B"]).toHaveLength(0);
    expect(comEquilibrio.rotas["B"]!.length).toBeGreaterThan(0);
    expect(comEquilibrio.custos.equilibrio).toBeLessThan(semEquilibrio.custos.equilibrio);
    expect(comEquilibrio.conflitos).toEqual([]);
  });

  it("modo lexicográfico: o primeiro objetivo da lista manda", () => {
    const perfil = {
      ...resolverPerfil({ perfilId: "otimizado" }),
      modo: "lexicografico" as const,
      objetivos: [
        { codigo: "naoAtendidas" as const, peso: 1 },
        { codigo: "deslocamento" as const, peso: 1 },
      ],
    };
    const ps = [
      parada("Baixa", 0.01, 0, { prioridade: 4 }),
      parada("Alta", 0.03, 0, { prioridade: 1 }),
    ];
    const r = programar(
      { paradas: ps, equipes: [equipe("A")], fixas: {}, cfg: otimizado, dist: distTeste },
      perfil,
    );
    expect(r.rotas["A"]).toEqual(["Baixa", "Alta"]); // só km importa depois de atender tudo
  });
});

describe("perfis legados com restrições novas", () => {
  it("a regra original não manda visita para equipe sem a habilidade; o motor reinsere onde cabe", () => {
    // ELE fora do ponto exato da base de Perto (encostar na base de outra equipe é contato)
    const ps = [
      parada("ELE", 0.012, 0.002, {
        requisitos: req({ habilidades: [{ codigo: "ELETRICA", nivel: 1 }] }),
      }),
      parada("Comum", 0.011),
    ];
    // (fora da reta das outras: a linha de Longe até ELE não passa por cima da rota de Perto)
    const es = [
      equipe("Perto", 0.01, 0),
      equipe("Longe", 0.3, 0.05, { habilidades: { ELETRICA: 1 } }),
    ];
    for (const perfilId of ["prioridade", "menor_roteiro"]) {
      const cfg = { ...cfgTeste, perfilId };
      const r = rodar(ps, es, cfg);
      expect(r.rotas["Longe"]).toContain("ELE");
      expect(r.rotas["Perto"]).not.toContain("ELE");
      semViolacoes(r, ps, es, cfg);
    }
  });

  it("almoço e janelas são respeitados também no perfil prioridade", () => {
    const ps = [
      parada("J", 0.01, 0, { janela: { inicioMin: h("07:00"), fimMin: h("07:30") } }),
      parada("Ok", 0.02),
    ];
    const es = [
      equipe("A", 0, 0, { almoco: { inicioMin: h("11:00"), fimMin: h("13:00"), duracaoMin: 60 } }),
    ];
    const r = rodar(ps, es, cfgTeste);
    expect(r.rotas["A"]).toEqual(["Ok"]);
    expect(r.naoAtendidas).toEqual([
      expect.objectContaining({ idEquipamento: "J", motivo: "Janela de horário" }),
    ]);
  });
});

describe("motor otimizado no exemplo de Porto Alegre", () => {
  const { dataset } = carregarExemplo();
  // Comparação com a regra original pela prioridade cadastrada: SLA dinâmico desligado aqui
  // (com ele, notas vencidas de prioridade menor podem passar à frente — ver sla.test.ts).
  const cfg = { ...CONFIG_PADRAO, perfilId: "otimizado", slaDinamico: false, tempoPreparoMin: 0 };
  const dist = provedorLinhaReta(cfg.fatorCorrecao).distanciaKm;

  it("nunca viola restrição dura e atende ao menos tantas notas de prioridade 1–2 quanto a regra de prioridade", () => {
    const equipes = equipesExemplo({ maxServicos: 6, kmMax: 40 });
    const novo = programar({ paradas: dataset.paradas, equipes, fixas: {}, cfg, dist }, undefined, {
      tempoMaxMs: 8000,
    });
    const legado = programar({
      paradas: dataset.paradas,
      equipes,
      fixas: {},
      cfg: { ...cfg, perfilId: "prioridade" },
      dist,
    });
    const ctx = criarContexto(cfg, dist);
    const porId = new Map(dataset.paradas.map((p) => [p.id, p]));
    for (const e of equipes) {
      const sim = simularRota(
        criarRecurso(e, cfg),
        (novo.rotas[e.id] ?? []).map((id) => porId.get(id)!),
        ctx,
      );
      expect(verificarRota(sim, ctx)).toEqual([]);
    }
    const urgentes = (r: typeof novo) =>
      Object.values(r.rotas)
        .flat()
        .reduce((n, id) => n + porId.get(id)!.notas.filter((x) => x.prioridade <= 2).length, 0);
    expect(urgentes(novo)).toBeGreaterThanOrEqual(urgentes(legado));
    expect(novo.custos.naoAtendidas).toBeLessThanOrEqual(legado.custos.naoAtendidas);
  }, 30000);
});
