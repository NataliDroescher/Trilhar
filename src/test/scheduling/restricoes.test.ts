import { describe, expect, it } from "vitest";
import type { CondicaoClimatica } from "@/lib/scheduling/modelo";
import { REQUISITOS_VAZIOS } from "@/lib/scheduling/modelo";
import { restricaoClima } from "@/lib/scheduling/restricoes/clima";
import { calcularLiberacao, verificarDependencias } from "@/lib/scheduling/restricoes/dependencia";
import { restricaoHabilidade } from "@/lib/scheduling/restricoes/habilidade";
import { restricaoIntervalo } from "@/lib/scheduling/restricoes/intervalo";
import { restricaoJanela } from "@/lib/scheduling/restricoes/janela";
import { restricaoJornada } from "@/lib/scheduling/restricoes/jornada";
import { restricaoKm } from "@/lib/scheduling/restricoes/km";
import { restricaoMaterial } from "@/lib/scheduling/restricoes/material";
import { restricaoRaio } from "@/lib/scheduling/restricoes/raio";
import { restricaoServicos } from "@/lib/scheduling/restricoes/servicos";
import { restricaoSincronismo } from "@/lib/scheduling/restricoes/sincronismo";
import { criarContexto } from "@/lib/scheduling/contexto";
import { simularRota } from "@/lib/scheduling/simulacao";
import { cfgTeste, ctxTeste, distTeste, equipe, h, parada, recurso } from "../helpers/fabricas";

const req = (over: Partial<typeof REQUISITOS_VAZIOS>) => ({ ...REQUISITOS_VAZIOS, ...over });

describe("restrição: habilidade", () => {
  const v = parada("V", 0.01, 0, {
    requisitos: req({ habilidades: [{ codigo: "ELETRICA", nivel: 3 }] }),
  });
  it("bloqueia equipe sem a habilidade ou com nível abaixo", () => {
    expect(restricaoHabilidade.compatibilidade!(v, recurso(equipe("A")), ctxTeste())?.codigo).toBe(
      "HABILIDADE",
    );
    expect(
      restricaoHabilidade.compatibilidade!(
        v,
        recurso(equipe("A", 0, 0, { habilidades: { ELETRICA: 2 } })),
        ctxTeste(),
      ),
    ).not.toBeNull();
  });
  it("aceita nível igual ou maior", () => {
    expect(
      restricaoHabilidade.compatibilidade!(
        v,
        recurso(equipe("A", 0, 0, { habilidades: { ELETRICA: 3 } })),
        ctxTeste(),
      ),
    ).toBeNull();
    expect(
      restricaoHabilidade.compatibilidade!(
        v,
        recurso(equipe("A", 0, 0, { habilidades: { ELETRICA: 5 } })),
        ctxTeste(),
      ),
    ).toBeNull();
  });
  it("nota sem requisito é compatível com qualquer equipe", () => {
    expect(
      restricaoHabilidade.compatibilidade!(parada("S", 0.01), recurso(equipe("A")), ctxTeste()),
    ).toBeNull();
  });
});

describe("restrição: raio", () => {
  it("bloqueia visita fora do raio a partir da base", () => {
    const r = recurso(equipe("A", 0, 0, { raioMaxKm: 5 }));
    expect(restricaoRaio.compatibilidade!(parada("Perto", 0.04), r, ctxTeste())).toBeNull(); // ~4,4 km
    expect(restricaoRaio.compatibilidade!(parada("Longe", 0.1), r, ctxTeste())?.codigo).toBe(
      "RAIO",
    ); // ~11 km
  });
  it("sem raio definido não restringe", () => {
    expect(
      restricaoRaio.compatibilidade!(parada("Longe", 1), recurso(equipe("A")), ctxTeste()),
    ).toBeNull();
  });
});

describe("restrição: material", () => {
  const v = parada("V", 0.01, 0, {
    requisitos: req({ materiais: [{ codigo: "CABO", quantidade: 2 }] }),
  });
  it("estoque não controlado não restringe", () => {
    expect(restricaoMaterial.compatibilidade!(v, recurso(equipe("A")), ctxTeste())).toBeNull();
  });
  it("bloqueia quando a equipe não tem a quantidade", () => {
    expect(
      restricaoMaterial.compatibilidade!(
        v,
        recurso(equipe("A", 0, 0, { estoque: { CABO: 1 } })),
        ctxTeste(),
      )?.codigo,
    ).toBe("MATERIAL");
    expect(
      restricaoMaterial.compatibilidade!(
        v,
        recurso(equipe("A", 0, 0, { estoque: { CABO: 2 } })),
        ctxTeste(),
      ),
    ).toBeNull();
  });
  it("na rota, soma o consumo das visitas", () => {
    const r = recurso(equipe("A", 0, 0, { estoque: { CABO: 3 } }));
    const w = parada("W", 0.02, 0, {
      requisitos: req({ materiais: [{ codigo: "CABO", quantidade: 2 }] }),
    });
    const sim = simularRota(r, [v, w], ctxTeste());
    expect(restricaoMaterial.rota!(sim, ctxTeste()).map((x) => x.visitaId)).toEqual(["W"]);
  });
});

describe("restrição: sincronismo", () => {
  it("nota que exige 2 equipes fica para atribuição manual", () => {
    const v = parada("V", 0.01, 0, { requisitos: req({ equipesNecessarias: 2 }) });
    expect(restricaoSincronismo.compatibilidade!(v, recurso(equipe("A")), ctxTeste())?.codigo).toBe(
      "SINCRONISMO",
    );
    expect(
      restricaoSincronismo.compatibilidade!(parada("S", 0.01), recurso(equipe("A")), ctxTeste()),
    ).toBeNull();
  });
});

describe("restrição: janela de tempo", () => {
  const r = recurso(equipe("A"));
  it("começar depois do fim da janela viola", () => {
    const v = parada("V", 0.01, 0, { janela: { inicioMin: h("07:00"), fimMin: h("08:00") } });
    const sim = simularRota(r, [v], ctxTeste());
    expect(restricaoJanela.rota!(sim, ctxTeste())[0]?.codigo).toBe("JANELA");
  });
  it("chegar antes do início espera e não viola", () => {
    const v = parada("V", 0.01, 0, { janela: { inicioMin: h("10:00"), fimMin: h("11:00") } });
    const sim = simularRota(r, [v], ctxTeste());
    expect(sim.passos[0]!.inicioMin).toBe(h("10:00"));
    expect(sim.esperaMin).toBeGreaterThan(100);
    expect(restricaoJanela.rota!(sim, ctxTeste())).toEqual([]);
  });
  it("ateConclusao exige terminar dentro da janela", () => {
    const v = parada("V", 0.01, 0, {
      tempoMin: 60,
      janela: { inicioMin: h("08:00"), fimMin: h("08:30"), ateConclusao: true },
    });
    expect(restricaoJanela.rota!(simularRota(r, [v], ctxTeste()), ctxTeste())).toHaveLength(1);
  });
});

describe("restrição: jornada e hora extra", () => {
  const visitas = [
    parada("P1", 0.01, 0, { tempoMin: 60 }),
    parada("P2", 0.011, 0, { tempoMin: 60 }),
  ];
  it("passar da jornada sem hora extra viola", () => {
    const sim = simularRota(recurso(equipe("A", 0, 0, { jornadaHoras: 2 })), visitas, ctxTeste());
    expect(restricaoJornada.rota!(sim, ctxTeste())[0]?.codigo).toBe("JORNADA");
  });
  it("hora extra permitida absorve o excesso e é contabilizada", () => {
    const sim = simularRota(
      recurso(equipe("A", 0, 0, { jornadaHoras: 2, horaExtraMaxMin: 30 })),
      visitas,
      ctxTeste(),
    );
    expect(restricaoJornada.rota!(sim, ctxTeste())).toEqual([]);
    expect(sim.horaExtraMin).toBeGreaterThan(0);
    expect(sim.horaExtraMin).toBeLessThan(30);
  });
});

describe("restrição: intervalo (almoço)", () => {
  it("o almoço é feito dentro da faixa e não conta como trabalho", () => {
    const e = equipe("A", 0, 0, {
      almoco: { inicioMin: h("12:00"), fimMin: h("13:30"), duracaoMin: 60 },
    });
    const visitas = [
      parada("M", 0.01, 0, { tempoMin: 230 }),
      parada("T", 0.02, 0, { tempoMin: 60 }),
    ];
    const sim = simularRota(recurso(e), visitas, ctxTeste());
    expect(sim.almocoInicioMin).toBe(h("12:00"));
    expect(sim.passos[1]!.inicioMin).toBeGreaterThanOrEqual(h("13:00"));
    expect(sim.trabalhoMin).toBeCloseTo(sim.deslocamentoMin + sim.servicoMin + sim.esperaMin, 6);
    expect(restricaoIntervalo.rota!(sim, ctxTeste())).toEqual([]);
  });
  it("serviço longo que atravessa a faixa inteira impede o almoço", () => {
    const e = equipe("A", 0, 0, {
      almoco: { inicioMin: h("12:00"), fimMin: h("13:30"), duracaoMin: 60 },
      inicioJornada: "11:00",
    });
    const sim = simularRota(recurso(e), [parada("L", 0.001, 0, { tempoMin: 200 })], ctxTeste());
    // almoça antes de sair (11:00 → espera até 12:00), então não fica pendente
    expect(sim.almocoPendente).toBe(false);
    const sim2 = simularRota(
      recurso({ ...e, almoco: { inicioMin: h("10:00"), fimMin: h("10:30"), duracaoMin: 60 } }),
      [parada("L", 0.001, 0, { tempoMin: 200 })],
      ctxTeste(),
    );
    expect(restricaoIntervalo.rota!(sim2, ctxTeste())[0]?.codigo).toBe("INTERVALO");
  });
});

describe("restrições: KM e serviços", () => {
  it("KM total acima do limite viola", () => {
    const sim = simularRota(
      recurso(equipe("A", 0, 0, { kmMax: 5 })),
      [parada("L", 0.1)],
      ctxTeste(),
    );
    expect(restricaoKm.rota!(sim, ctxTeste())[0]?.codigo).toBe("KM");
  });
  it("serviços contam por nota", () => {
    const sim = simularRota(
      recurso(equipe("A", 0, 0, { maxServicos: 2 })),
      [parada("P", 0.01, 0, { qtdNotas: 3 })],
      ctxTeste(),
    );
    expect(restricaoServicos.rota!(sim, ctxTeste())[0]?.codigo).toBe("SERVICOS");
  });
});

describe("restrição: clima", () => {
  const v = parada("V", 0.01, 0, {
    requisitos: req({ clima: { ventoKmhMax: 40, semTempestade: true } }),
  });
  const cond = (over: Partial<CondicaoClimatica>): CondicaoClimatica => ({
    inicioMin: h("08:00"),
    chuvaMmH: 0,
    ventoKmh: 10,
    rajadaKmh: 20,
    tempestade: false,
    tempC: 22,
    ...over,
  });
  const ctxCom = (c: CondicaoClimatica[] | null, cfg = {}) =>
    criarContexto({ ...cfgTeste, ...cfg }, distTeste, { clima: () => c });
  it("previsão dentro do limite não viola", () => {
    expect(
      restricaoClima.rota!(
        simularRota(recurso(equipe("A")), [v], ctxCom([cond({})])),
        ctxCom([cond({})]),
      ),
    ).toEqual([]);
  });
  it("vento acima do limite ou tempestade viola", () => {
    const c1 = ctxCom([cond({ ventoKmh: 55 })]);
    expect(restricaoClima.rota!(simularRota(recurso(equipe("A")), [v], c1), c1)[0]?.codigo).toBe(
      "CLIMA",
    );
    const c2 = ctxCom([cond({ tempestade: true })]);
    expect(
      restricaoClima.rota!(simularRota(recurso(equipe("A")), [v], c2), c2)[0]?.mensagem,
    ).toContain("tempestade");
  });
  it("sem previsão: permite por padrão, bloqueia se configurado", () => {
    const permitir = ctxCom(null);
    expect(
      restricaoClima.rota!(simularRota(recurso(equipe("A")), [v], permitir), permitir),
    ).toEqual([]);
    const bloquear = ctxCom(null, { climaSemPrevisao: "bloquear" });
    expect(
      restricaoClima.rota!(simularRota(recurso(equipe("A")), [v], bloquear), bloquear),
    ).toHaveLength(1);
  });
});

describe("restrição: dependência", () => {
  const a = parada("A", 0.01, 0, { tempoMin: 60 });
  const b = parada("B", 0.012, 0, { dependeDe: ["A"] });
  const todas = new Set(["A", "B"]);
  it("B antes de A terminar viola; depois não", () => {
    const r1 = simularRota(recurso(equipe("E1")), [b], ctxTeste());
    const r2 = simularRota(recurso(equipe("E2")), [a], ctxTeste());
    expect(verificarDependencias([r1, r2], todas)[0]?.codigo).toBe("DEPENDENCIA");
    const lib = calcularLiberacao([r1, r2]);
    const r1b = simularRota(recurso(equipe("E1")), [b], ctxTeste(), lib);
    expect(verificarDependencias([r1b, r2], todas)).toEqual([]);
  });
  it("dependência não programada viola; fora do conjunto (já executada) não", () => {
    const r = simularRota(recurso(equipe("E1")), [b], ctxTeste());
    expect(verificarDependencias([r], todas)).toHaveLength(1);
    expect(verificarDependencias([r], new Set(["B"]))).toEqual([]);
  });
});
