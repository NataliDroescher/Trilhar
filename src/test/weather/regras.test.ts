import { describe, expect, it } from "vitest";
import type { Parada } from "@/lib/domain/types";
import { programar } from "@/lib/scheduling";
import { REQUISITOS_VAZIOS, type CondicaoClimatica } from "@/lib/scheduling/modelo";
import { limitesUltrapassados } from "@/lib/scheduling/restricoes/clima";
import { combinarRequisitos } from "@/lib/excel/visitas";
import { provedorOpenMeteo } from "@/lib/weather/openMeteo";
import { climaDaPrevisao } from "@/lib/weather/previsao";
import {
  alertaChuvaForte,
  avisoChanceChuva,
  avisosDaVisita,
  comRegraClimaPadrao,
  proximoDiaBom,
  remarcarPorClima,
  servicoSemChuva,
} from "@/lib/weather/regras";
import { celula, type CondicaoHoraria, type PrevisaoDoDia } from "@/lib/weather/tipos";
import { cfgTeste, distTeste, equipe, h, parada } from "../helpers/fabricas";

const cond = (over: Partial<CondicaoClimatica> = {}): CondicaoClimatica => ({
  inicioMin: h("10:00"),
  chuvaMmH: 0,
  ventoKmh: 0,
  rajadaKmh: 0,
  tempestade: false,
  tempC: 22,
  ...over,
});

/** Previsão de um dia para a célula de (0.01, 0) com chance de chuva por hora. */
function previsao(dia: string, prob: (hora: number) => number, mm = () => 0): PrevisaoDoDia {
  const horas: CondicaoHoraria[] = Array.from({ length: 24 }, (_, i) => ({
    hora: `${dia}T${String(i).padStart(2, "0")}:00`,
    chuvaMmH: mm(),
    ventoKmh: 5,
    rajadaKmh: 10,
    tempestade: false,
    tempC: 22,
    codigo: 1,
    probChuvaPct: prob(i),
  }));
  return {
    dia,
    provedor: "teste",
    passo: 0.1,
    celulas: { [celula({ lat: 0.01, lng: 0 }).chave]: horas },
    obtidaEm: new Date().toISOString(),
  };
}

const termografia = (id: string, over: Partial<Parada> = {}) =>
  parada(id, 0.01, 0, {
    requisitos: comRegraClimaPadrao("Termografia", undefined)!,
    nota: { tipoServico: "Termografia" },
    ...over,
  });

describe("termografia e ultrassom: chance de chuva", () => {
  it("reconhece os tipos com ou sem acento e maiúsculas", () => {
    expect(servicoSemChuva("TERMOGRAFIA")).toBe(true);
    expect(servicoSemChuva("Inspeção por Ultrassom")).toBe(true);
    expect(servicoSemChuva("ultra-som")).toBe(true);
    expect(servicoSemChuva("Poda")).toBe(false);
  });

  it("aplica 30% e mantém um limite cadastrado mais restritivo", () => {
    expect(comRegraClimaPadrao("Termografia", undefined)?.clima?.probChuvaMaxPct).toBe(30);
    const cadastrado = { ...REQUISITOS_VAZIOS, clima: { probChuvaMaxPct: 10, ventoKmhMax: 40 } };
    expect(comRegraClimaPadrao("Ultrassom", cadastrado)?.clima).toEqual({
      probChuvaMaxPct: 10,
      ventoKmhMax: 40,
    });
    expect(comRegraClimaPadrao("Poda", undefined)).toBeUndefined();
  });

  it("bloqueia acima de 30%, aceita até 30%", () => {
    const lim = { probChuvaMaxPct: 30 };
    expect(limitesUltrapassados(lim, cond({ probChuvaPct: 31 }))).toHaveLength(1);
    expect(limitesUltrapassados(lim, cond({ probChuvaPct: 30 }))).toHaveLength(0);
    // sem a probabilidade, chuva prevista conta como certa
    expect(limitesUltrapassados(lim, cond({ chuvaMmH: 0.4 }))).toHaveLength(1);
    expect(limitesUltrapassados(lim, cond())).toHaveLength(0);
  });

  it("avisa chance de chuva entre 1% e 30%", () => {
    const lim = { probChuvaMaxPct: 30 };
    expect(avisoChanceChuva(lim, [cond({ probChuvaPct: 20 })])).toMatch(/20%/);
    expect(avisoChanceChuva(lim, [cond({ probChuvaPct: 0 })])).toBeNull();
    expect(avisoChanceChuva(undefined, [cond({ probChuvaPct: 20 })])).toBeNull();
  });

  it("combina o limite das notas da visita pelo mais restritivo", () => {
    const r = combinarRequisitos([
      { ...REQUISITOS_VAZIOS, clima: { probChuvaMaxPct: 30 } },
      { ...REQUISITOS_VAZIOS, clima: { probChuvaMaxPct: 20 } },
    ]);
    expect(r?.clima?.probChuvaMaxPct).toBe(20);
  });

  it("o motor não programa termografia com 50% de chance de chuva o dia todo", () => {
    const prev = previsao("2026-11-26", () => 50);
    const r = programar({
      paradas: [termografia("T1"), parada("P1", 0.02)],
      equipes: [equipe("A")],
      fixas: {},
      cfg: cfgTeste,
      dist: distTeste,
      clima: climaDaPrevisao(prev),
    });
    expect(r.rotas["A"]).toEqual(["P1"]);
    expect(r.naoAtendidas.find((n) => n.idEquipamento === "T1")?.motivo).toBe(
      "Restrição climática",
    );
  });

  it("os demais serviços saem mesmo com chuva forte", () => {
    const prev = previsao(
      "2026-11-26",
      () => 90,
      () => 25,
    );
    const r = programar({
      paradas: [parada("P1", 0.02)],
      equipes: [equipe("A")],
      fixas: {},
      cfg: cfgTeste,
      dist: distTeste,
      clima: climaDaPrevisao(prev),
    });
    expect(r.rotas["A"]).toEqual(["P1"]);
  });
});

describe("alerta de chuva intensa", () => {
  it("atenção: ≥10 mm/h com chance ≥60%", () => {
    expect(alertaChuvaForte([cond({ chuvaMmH: 12, probChuvaPct: 70 })], [])?.nivel).toBe("atencao");
    expect(alertaChuvaForte([cond({ chuvaMmH: 12, probChuvaPct: 40 })], [])).toBeNull();
  });
  it("alerta: ≥20 mm/h ou ≥50 mm no dia", () => {
    expect(alertaChuvaForte([cond({ chuvaMmH: 22, probChuvaPct: 30 })], [])?.nivel).toBe("alerta");
    const dia = Array.from({ length: 10 }, (_, i) => cond({ inicioMin: i * 60, chuvaMmH: 6 }));
    expect(alertaChuvaForte([cond()], dia)?.mensagem).toMatch(/60 mm/);
  });
  it("avisos da visita juntam chance de chuva e chuva forte", () => {
    const prev = previsao(
      "2026-11-26",
      () => 25,
      () => 0,
    );
    const v = termografia("T1");
    const avisos = avisosDaVisita(v, h("09:00"), h("10:00"), climaDaPrevisao(prev));
    expect(avisos.map((a) => a.nivel)).toEqual(["chance_chuva"]);
  });
});

describe("próximo dia bom", () => {
  const expediente = { inicioMin: h("08:00"), fimMin: h("17:00") };
  it("pula os dias com chuva e devolve o primeiro dia bom", () => {
    const dias = [
      previsao("2026-11-27", () => 80),
      previsao("2026-11-28", (hora) => (hora < 13 ? 60 : 10)),
    ];
    expect(proximoDiaBom(termografia("T1"), dias, expediente)).toBe("2026-11-28");
  });
  it("null quando nenhum dia da previsão serve", () => {
    expect(proximoDiaBom(termografia("T1"), [previsao("2026-11-27", () => 80)], expediente)).toBe(
      null,
    );
  });
  it("remarca em ordem de prioridade", () => {
    const dias = [previsao("2026-11-27", () => 0)];
    const r = remarcarPorClima(
      [termografia("T3", { prioridade: 3 }), termografia("T1", { prioridade: 1 })],
      dias,
      expediente,
    );
    expect(r.map((x) => [x.visitaId, x.dia])).toEqual([
      ["T1", "2026-11-27"],
      ["T3", "2026-11-27"],
    ]);
  });
});

describe("Open-Meteo: chance de chuva e período", () => {
  it("pede precipitation_probability e o período inteiro", async () => {
    let url = "";
    const p = provedorOpenMeteo({
      fetch: (async (u: string) => {
        url = u;
        return new Response(
          JSON.stringify({
            hourly: {
              time: ["2026-11-27T10:00"],
              temperature_2m: [20],
              precipitation: [0.2],
              precipitation_probability: [25],
              wind_speed_10m: [5],
              wind_gusts_10m: [9],
              weather_code: [61],
            },
          }),
        );
      }) as typeof fetch,
    });
    const [horas] = await p.previsaoHoraria([{ lat: -29, lng: -51 }], "2026-11-27", "2026-12-03");
    expect(url).toContain("precipitation_probability");
    expect(url).toContain("end_date=2026-12-03");
    expect(horas![0]!.probChuvaPct).toBe(25);
  });
});
