import { describe, expect, it } from "vitest";
import { CONFIG_PADRAO } from "@/lib/domain/types";
import { aplicarRequisitosPorTipo } from "@/lib/excel/visitas";
import { provedorLinhaReta } from "@/lib/routing/distance";
import { calcularMetricas } from "@/lib/routing/metrics";
import { programar } from "@/lib/scheduling";
import { criarContexto } from "@/lib/scheduling/contexto";
import { metricasDaRota } from "@/lib/scheduling/metricas";
import { carregarExemplo, equipesExemplo } from "../helpers/exemplo";
import { equipe, parada } from "../helpers/fabricas";

const { dataset } = carregarExemplo();
const dist = provedorLinhaReta(CONFIG_PADRAO.fatorCorrecao).distanciaKm;

describe("métricas de exibição pela simulação", () => {
  it("sem dados novos, batem com calcularMetricas em todas as rotas do exemplo", () => {
    for (const retornarBase of [false, true]) {
      const cfg = { ...CONFIG_PADRAO, retornarBase };
      const equipes = equipesExemplo();
      const r = programar({ paradas: dataset.paradas, equipes, fixas: {}, cfg, dist });
      const porId = new Map(dataset.paradas.map((p) => [p.id, p]));
      const ctx = criarContexto(cfg, dist);
      for (const e of equipes) {
        const ps = (r.rotas[e.id] ?? []).map((id) => porId.get(id)!);
        const antiga = calcularMetricas(e, ps, cfg, dist);
        const nova = metricasDaRota(e, ps, ctx);
        expect({
          ...nova,
          alertas: undefined,
          horaExtraMin: undefined,
          trechos: nova.trechos.map((t) => ({
            ...t,
            inicioServicoMin: undefined,
            ajustes: undefined,
          })),
        }).toEqual({
          ...antiga,
          alertas: undefined,
          horaExtraMin: undefined,
          trechos: antiga.trechos.map((t) => ({
            ...t,
            inicioServicoMin: undefined,
            ajustes: undefined,
          })),
        });
        expect(nova.alertas).toEqual([]);
      }
    }
  });

  it("aponta restrições violadas por atribuição manual (ex.: habilidade)", () => {
    const v = parada("V", 0.01, 0, {
      requisitos: {
        habilidades: [{ codigo: "ELETRICA", nivel: 2 }],
        materiais: [],
        equipesNecessarias: 1,
      },
    });
    const m = metricasDaRota(equipe("A"), [v], criarContexto({ ...CONFIG_PADRAO }, dist));
    expect(m.alertas).toEqual(["A: falta ELETRICA nível 2 (tem 0)"]);
  });
});

describe("requisitos cadastrados na tela", () => {
  it("sobrescrevem os da planilha e recombinam a visita", () => {
    const ps = [parada("P", 0, 0, { nota: { tipoServico: "Poda de árvore" } })];
    const r = aplicarRequisitosPorTipo(ps, {
      podadearvore: {
        habilidades: [{ codigo: "PODA", nivel: 2 }],
        materiais: [],
        equipesNecessarias: 1,
      },
    });
    expect(r[0]!.requisitos?.habilidades).toEqual([{ codigo: "PODA", nivel: 2 }]);
    expect(r[0]!.notas[0]!.requisitos?.habilidades).toEqual([{ codigo: "PODA", nivel: 2 }]);
    expect(aplicarRequisitosPorTipo(ps, {})).toBe(ps);
  });
});

describe("tempo de montar a cena", () => {
  const cfg = { ...CONFIG_PADRAO, fatorCorrecao: 1, velocidadeKmh: 30, tempoPreparoMin: 20 };
  const d = provedorLinhaReta(1).distanciaKm;
  // equipamento com 3 notas (3 × 20 min) e outro com 1 nota (30 min)
  const tres = parada("E1", 0.01, 0, { tempoMin: 60, qtdNotas: 3 });
  const uma = parada("E2", 0.02, 0, { tempoMin: 30 });

  it("conta uma vez por equipamento visitado, não por nota", () => {
    const m = metricasDaRota(equipe("A"), [tres, uma], criarContexto(cfg, d));
    expect(m.servicos).toBe(4);
    expect(m.servicoMin).toBe(90);
    expect(m.preparoMin).toBe(40);
    expect(m.tempoTotalMin).toBeCloseTo(m.deslocamentoMin + 90 + 40, 9);
    // chegada no 2º equipamento = saída do 1º (preparo + 60 min de serviço) + deslocamento
    const [t1, t2] = m.trechos;
    expect(t1!.saidaMin - t1!.chegadaMin).toBeCloseTo(80, 9);
    expect(t2!.saidaMin - t2!.chegadaMin).toBeCloseTo(50, 9);
    // regras originais calculam igual
    const antiga = calcularMetricas(equipe("A"), [tres, uma], cfg, d);
    expect(antiga.preparoMin).toBe(40);
    expect(antiga.tempoTotalMin).toBeCloseTo(m.tempoTotalMin, 9);
  });

  it("entra na jornada: o que não cabe com o preparo fica sem atribuição", () => {
    // jornada de 1 h: 50 min de serviço cabem sem preparo, mas não com os 20 min de cena
    const v = parada("V", 0.001, 0, { tempoMin: 50 });
    const e = equipe("A", 0, 0, { jornadaHoras: 1 });
    for (const perfilId of ["prioridade", "menor_roteiro", "otimizado"]) {
      const sem = programar({
        paradas: [v],
        equipes: [e],
        fixas: {},
        cfg: { ...cfg, perfilId, tempoPreparoMin: 0 },
        dist: d,
      });
      const com = programar({
        paradas: [v],
        equipes: [e],
        fixas: {},
        cfg: { ...cfg, perfilId },
        dist: d,
      });
      expect(sem.rotas["A"]).toEqual(["V"]);
      expect(com.naoAtendidas.map((n) => n.idEquipamento)).toEqual(["V"]);
    }
  });
});
