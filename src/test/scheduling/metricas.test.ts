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
