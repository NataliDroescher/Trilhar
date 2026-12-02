import { describe, expect, it } from "vitest";
import type { Configuracao, Parada, Rotas } from "@/lib/domain/types";
import { programar } from "@/lib/scheduling";
import { criarContexto, criarRecurso } from "@/lib/scheduling/contexto";
import { restricaoJornada } from "@/lib/scheduling/restricoes/jornada";
import { simularRota } from "@/lib/scheduling/simulacao";
import { aplicarSla, bonusSla, folgaDias, prioridadeEfetiva } from "@/lib/scheduling/sla";
import { cfgTeste, distTeste, equipe, parada } from "../helpers/fabricas";

const DIA = new Date(2026, 10, 26); // dia programado
const dias = (n: number) => new Date(new Date(2026, 10, 27).getTime() + n * 86_400_000); // n dias após o fim do dia programado
const otimizado: Configuracao = { ...cfgTeste, perfilId: "otimizado" };

/** Visita com uma nota de prioridade e prazo explícitos. */
const comPrazo = (
  id: string,
  lat: number,
  prioridade: number,
  prazo: Date | null,
  over: Partial<Parada> = {},
) => parada(id, lat, 0, { prioridade, tempoMin: 240, nota: { dataLimite: prazo }, ...over });

describe("SLA dinâmico: prioridade efetiva", () => {
  it("folga medida do fim do dia programado até o prazo", () => {
    expect(folgaDias(dias(0), DIA)).toBe(0);
    expect(folgaDias(dias(2), DIA)).toBe(2);
    expect(folgaDias(new Date(2026, 10, 20), DIA)).toBe(-7);
  });

  it("bônus por faixa de folga", () => {
    expect(bonusSla(-3)).toBe(2.5);
    expect(bonusSla(0)).toBe(2.5);
    expect(bonusSla(0.5)).toBe(1.5);
    expect(bonusSla(2)).toBe(1);
    expect(bonusSla(6)).toBe(0.5);
    expect(bonusSla(30)).toBe(0);
  });

  it("P3 perto de vencer passa à frente de P1 folgada; entre vencidas a ordem se mantém", () => {
    const n = (p: number, prazo: Date) => comPrazo("x", 0, p, prazo).notas[0]!;
    const p3VenceAmanha = prioridadeEfetiva(n(3, dias(0.5)), DIA);
    const p1Folgada = prioridadeEfetiva(n(1, dias(20)), DIA);
    expect(p3VenceAmanha).toBe(1.5);
    expect(p1Folgada).toBe(1);
    const p2Vencida = prioridadeEfetiva(n(2, dias(-2)), DIA);
    expect(p2Vencida).toBeLessThan(p1Folgada);
    expect(prioridadeEfetiva(n(1, dias(-2)), DIA)).toBeLessThan(
      prioridadeEfetiva(n(3, dias(-2)), DIA),
    );
  });

  it("nota sem prazo mantém a prioridade cadastrada; a visita usa a menor das notas", () => {
    const [v] = aplicarSla([comPrazo("V", 0, 4, null)], DIA);
    expect(v!.prioridadeEfetiva).toBe(4);
  });

  it("no roteiro, com vaga para uma nota só, a P2 vencida ganha da P1 folgada", () => {
    const ps = [
      comPrazo("P1folgada", 0.01, 1, dias(20)),
      comPrazo("P2vencida", 0.012, 2, dias(-1)),
    ];
    const e = [equipe("A", 0, 0, { jornadaHoras: 4.5 })];
    const com = programar({
      paradas: ps,
      equipes: e,
      fixas: {},
      cfg: otimizado,
      dist: distTeste,
      dataPlano: DIA,
    });
    expect(com.rotas["A"]).toEqual(["P2vencida"]);
    const sem = programar({
      paradas: ps,
      equipes: e,
      fixas: {},
      cfg: { ...otimizado, slaDinamico: false },
      dist: distTeste,
      dataPlano: DIA,
    });
    expect(sem.rotas["A"]).toEqual(["P1folgada"]);
  });

  it("faixas configuráveis: sem bônus, a prioridade cadastrada decide", () => {
    const ps = [
      comPrazo("P1folgada", 0.01, 1, dias(20)),
      comPrazo("P2vencida", 0.012, 2, dias(-1)),
    ];
    const r = programar({
      paradas: ps,
      equipes: [equipe("A", 0, 0, { jornadaHoras: 4.5 })],
      fixas: {},
      cfg: { ...otimizado, faixasSla: [{ ateDias: 0, bonus: 0 }] },
      dist: distTeste,
      dataPlano: DIA,
    });
    expect(r.rotas["A"]).toEqual(["P1folgada"]);
  });

  it("perfis originais ignoram o SLA (comportamento antigo preservado)", () => {
    const ps = [
      comPrazo("P1folgada", 0.01, 1, dias(20)),
      comPrazo("P2vencida", 0.012, 2, dias(-1)),
    ];
    const r = programar({
      paradas: ps,
      equipes: [equipe("A", 0, 0, { jornadaHoras: 4.5 })],
      fixas: {},
      cfg: cfgTeste,
      dist: distTeste,
      dataPlano: DIA,
    });
    expect(r.rotas["A"]).toEqual(["P1folgada"]);
  });
});

describe("reserva de capacidade para urgências", () => {
  it("o planejamento não ocupa a parte reservada da jornada", () => {
    // 2 × 210 min + deslocamento ≈ 424 min: cabe em 480, não cabe em 480 − 15% (408)
    const ps = [
      parada("A1", 0.01, 0, { tempoMin: 210 }),
      parada("A2", 0.011, 0, { tempoMin: 210 }),
    ];
    const e = [equipe("A", 0, 0, { jornadaHoras: 8 })];
    const sem = programar({ paradas: ps, equipes: e, fixas: {}, cfg: otimizado, dist: distTeste });
    expect(sem.rotas["A"]).toHaveLength(2);
    const com = programar({
      paradas: ps,
      equipes: e,
      fixas: {},
      cfg: { ...otimizado, reservaUrgenciaPct: 15 },
      dist: distTeste,
    });
    expect(com.rotas["A"]).toHaveLength(1);
    expect(com.naoAtendidas[0]!.motivo).toBe("Jornada");
    expect(com.naoAtendidas[0]!.detalhes![0]).toMatch(/72 min reservados para urgências/);
  });

  it("vale também nos perfis originais (validação da jornada)", () => {
    const ps = [
      parada("A1", 0.01, 0, { tempoMin: 210 }),
      parada("A2", 0.011, 0, { tempoMin: 210 }),
    ];
    const r = programar({
      paradas: ps,
      equipes: [equipe("A")],
      fixas: {},
      cfg: { ...cfgTeste, reservaUrgenciaPct: 15 },
      dist: distTeste,
    });
    expect(r.rotas["A"]).toHaveLength(1);
  });

  it("limite da restrição de jornada desconta a reserva", () => {
    const cfg = { ...cfgTeste, reservaUrgenciaPct: 10 };
    const ctx = criarContexto(cfg, distTeste);
    const sim = simularRota(
      criarRecurso(equipe("A", 0, 0, { jornadaHoras: 4 }), cfg),
      [parada("X", 0.001, 0, { tempoMin: 230 })],
      ctx,
    );
    expect(restricaoJornada.rota!(sim, ctx)).toHaveLength(1); // 230 > 240 − 24
  });
});

describe("estabilidade ao reotimizar", () => {
  // 6 visitas perto da base de A; B fica longe. O plano combinado colocou 3 em cada equipe.
  const ps = Array.from({ length: 6 }, (_, i) => parada(`V${i}`, 0.01 + i * 0.002));
  const equipes = [equipe("A", 0, 0), equipe("B", 0.1, 0)];
  const anterior: Rotas = { A: ["V0", "V1", "V2"], B: ["V3", "V4", "V5"] };
  const mudancas = (r: Rotas) =>
    Object.entries(anterior).reduce(
      (n, [eq, ids]) => n + ids.filter((id) => !(r[eq] ?? []).includes(id)).length,
      0,
    );

  // As regiões (rotas sem cruzamento) vêm antes: sem equilíbrio de regiões (tolerância enorme)
  // tudo fica na região de A; com o equilíbrio padrão, B fica com as 3 mais perto dela.
  it("sem plano anterior tudo fica com A; com ele, mantém as atribuições combinadas", () => {
    const livre = programar({
      paradas: ps,
      equipes,
      fixas: {},
      cfg: { ...otimizado, toleranciaCargaPct: 1e9, pesos: { equilibrio: 0 } },
      dist: distTeste,
    });
    expect(mudancas(livre.rotas)).toBeGreaterThan(0);
    const estavel = programar({
      paradas: ps,
      equipes,
      fixas: {},
      cfg: { ...otimizado, pesos: { equilibrio: 0, estabilidade: 50 } },
      dist: distTeste,
      planoAnterior: anterior,
    });
    expect(mudancas(estavel.rotas)).toBe(0);
    expect(estavel.custos.estabilidade).toBe(0);
  });

  it("peso de estabilidade zero libera a troca", () => {
    const r = programar({
      paradas: ps,
      equipes,
      fixas: {},
      cfg: { ...otimizado, toleranciaCargaPct: 1e9, pesos: { equilibrio: 0, estabilidade: 0 } },
      dist: distTeste,
      planoAnterior: anterior,
    });
    expect(r.custos.estabilidade).toBeGreaterThan(0);
  });
});
