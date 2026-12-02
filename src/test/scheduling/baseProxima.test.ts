/**
 * Distância máxima da base (raio, padrão 90 km) e roteirização de região com K equipes.
 * A distribuição em si (regiões convexas, rotas sem cruzar) está em regioesConvexas.test.ts.
 */
import { describe, expect, it } from "vitest";
import { raioEfetivoKm, type Equipe, type Parada } from "@/lib/domain/types";
import { programar } from "@/lib/scheduling";
import { escolherEquipes, roteirizarRegiao } from "@/lib/scheduling/roteirizarRegiao";
import { medirPlano } from "../helpers/medidas";
import { cfgTeste, distTeste, equipe, parada } from "../helpers/fabricas";

// distTeste: linha reta × 1 → 0,01 grau ≈ 1,11 km.
const cfg = { ...cfgTeste, raioMaxBaseKm: 90 };
const mapa = (ps: Parada[]) => new Map(ps.map((p) => [p.id, p]));
const regiao = (ps: Parada[], equipes: Equipe[], c = cfg, numEquipes?: number) =>
  roteirizarRegiao({
    selecionadas: ps,
    equipes,
    rotasAtuais: {},
    paradasPorId: mapa(ps),
    cfg: c,
    dist: distTeste,
    numEquipes,
  });
const cruzamentos = (rotas: Record<string, string[]>, equipes: Equipe[], ps: Parada[]) =>
  medirPlano({ rotas, equipes, porId: mapa(ps), retornar: false, dist: distTeste })
    .cruzamentosEntreEquipes;

describe("distância máxima da base", () => {
  it("raio efetivo: o menor entre o da planilha e o da configuração (0 = sem limite)", () => {
    expect(raioEfetivoKm({ raioMaxKm: undefined }, { raioMaxBaseKm: 90 })).toBe(90);
    expect(raioEfetivoKm({ raioMaxKm: 40 }, { raioMaxBaseKm: 90 })).toBe(40);
    expect(raioEfetivoKm({ raioMaxKm: undefined }, { raioMaxBaseKm: 0 })).toBeUndefined();
  });

  it("fora da distância máxima de todas as equipes: pendente, com a base mais próxima no relatório", () => {
    const norte = equipe("Norte", 1, 0, { kmMax: 500 });
    const sul = equipe("Sul", -1, 0, { kmMax: 500 });
    const meio = parada("Meio", 0, 0); // ~111 km de cada base
    const r = regiao([meio], [norte, sul]);
    expect(r.rotas["Norte"] ?? []).toEqual([]);
    expect(r.rotas["Sul"] ?? []).toEqual([]);
    expect(r.naoAtendidas).toEqual([
      expect.objectContaining({
        idEquipamento: "Meio",
        motivo: "Fora do raio de todas as equipes",
      }),
    ]);
    expect(r.naoAtendidas[0]!.detalhes?.[0]).toMatch(
      /^Base mais próxima: (Norte|Sul) a 111\.\d km \(máximo 90 km\)$/,
    );
    // sem limite (0), a nota é atendida
    expect(regiao([meio], [norte, sul], { ...cfg, raioMaxBaseKm: 0 }).naoAtendidas).toEqual([]);
  });

  it("equipe da região cheia: o excedente vai para outra equipe do raio (sem cruzar), nunca para uma fora dele", () => {
    const a = equipe("A", 0, 0, { maxServicos: 1 });
    const b = equipe("B", 0.5, 0.05); // ~55 km
    const c = equipe("C", 2, 0, { kmMax: 1000 }); // ~222 km: fora dos 90 km
    const ps = [
      parada("x1", 0.01, 0, { prioridade: 1 }),
      parada("x2", 0.012, 0.001, { prioridade: 2 }),
    ];
    const semEquilibrio = { ...cfg, toleranciaCargaPct: 1e9 };
    const r = regiao(ps, [a, b, c], semEquilibrio);
    expect(r.rotas["A"]).toEqual(["x1"]);
    expect(r.rotas["B"]).toEqual(["x2"]);
    expect(r.rotas["C"] ?? []).toEqual([]);
    expect(r.conflitos).toEqual([]);

    // B também cheia: fica pendente (C está além dos 90 km), com o motivo
    const r2 = regiao(ps, [a, { ...b, maxServicos: 0 }, c], semEquilibrio);
    expect(r2.rotas["C"] ?? []).toEqual([]);
    expect(r2.naoAtendidas).toEqual([
      expect.objectContaining({ idEquipamento: "x2", motivo: "Limite de serviços" }),
    ]);
  });

  it("vale também no perfil otimizado: ninguém recebe nota além da distância máxima", () => {
    const norte = equipe("Norte", 1, 0);
    const ps = [parada("perto", 1.01, 0), parada("longe", 0, 0)];
    const r = programar({
      paradas: ps,
      equipes: [norte],
      fixas: {},
      cfg: { ...cfg, perfilId: "otimizado" },
      dist: distTeste,
      agora: new Date(2026, 10, 25, 7),
    });
    expect(r.rotas["Norte"]).toEqual(["perto"]);
    expect(r.naoAtendidas).toEqual([
      expect.objectContaining({
        idEquipamento: "longe",
        motivo: "Fora do raio de todas as equipes",
      }),
    ]);
  });
});

describe("região selecionada: quantas equipes atendem (K)", () => {
  const cap = { maxServicos: 30 };
  const equipes = [
    equipe("O", 0, 0, cap),
    equipe("L", 0, 0.6, cap),
    equipe("N", 0.6, 0.3, cap),
    equipe("Longe", 3, 3, cap), // fora do raio de toda a seleção
  ];
  const ps: Parada[] = [];
  for (let i = 0; i < 7; i++)
    for (let j = 0; j < 3; j++)
      ps.push(
        parada(`p${i}${j}`, 0.1 + j * 0.03 + (i % 2) * 0.01, 0.12 + i * 0.05, { tempoMin: 5 }),
      );

  it("sem K, usa todas as equipes disponíveis; rotas sem cruzar", () => {
    const r = regiao(ps, equipes);
    expect(r.equipesUsadas.map((e) => e.id)).toEqual(["O", "L", "N", "Longe"]);
    expect(r.naoAtendidas).toEqual([]);
    expect(r.conflitos).toEqual([]);
    expect(cruzamentos(r.rotas, equipes, ps)).toBe(0);
  });

  it("com K, ficam as K que mais alcançam a seleção; as demais não recebem nada", () => {
    expect(escolherEquipes(equipes, ps, 2, cfg, distTeste).map((e) => e.id)).toEqual(["O", "L"]);
    for (const k of [1, 2, 3]) {
      const r = regiao(ps, equipes, cfg, k);
      expect(r.equipesUsadas).toHaveLength(k);
      const usadas = new Set(r.equipesUsadas.map((e) => e.id));
      for (const [eq, ids] of Object.entries(r.rotas)) if (!usadas.has(eq)) expect(ids).toEqual([]);
      expect(r.naoAtendidas).toEqual([]);
      expect(r.conflitos).toEqual([]);
      expect(cruzamentos(r.rotas, equipes, ps)).toBe(0);
      // todas as K equipes recebem notas (carga dividida)
      for (const e of r.equipesUsadas) expect(r.rotas[e.id]!.length).toBeGreaterThan(0);
    }
  });

  it("confere o plano inteiro: rota já existente de outra equipe que cruza vira conflito", () => {
    // rota antiga de "L" atravessa a área; a região é roteirizada só com "O" (K = 1)
    const antigos = [parada("v1", 0.2, 0.05), parada("v2", 0.05, 0.4)];
    const todas = [...ps, ...antigos];
    const r = roteirizarRegiao({
      selecionadas: ps,
      equipes,
      rotasAtuais: { L: ["v1", "v2"] },
      paradasPorId: mapa(todas),
      cfg,
      dist: distTeste,
      numEquipes: 1,
    });
    expect(r.equipesUsadas.map((e) => e.id)).toEqual(["O"]);
    expect(r.conflitos.length).toBeGreaterThan(0);
    expect(r.conflitos[0]!.equipes).toContain("L");
  });
});
