import { describe, expect, it, vi } from "vitest";
import type { Parada } from "@/lib/domain/types";
import { programar } from "@/lib/scheduling";
import { criarContexto, criarRecurso } from "@/lib/scheduling/contexto";
import { REQUISITOS_VAZIOS, type LimitesClimaticos } from "@/lib/scheduling/modelo";
import { primeiroHorarioComClima, simularRota } from "@/lib/scheduling/simulacao";
import { provedorOpenMeteo } from "@/lib/weather/openMeteo";
import { celulasDosLocais, climaDaPrevisao, minutosNoDia, piorCaso } from "@/lib/weather/previsao";
import { avaliarRiscoClimatico, proporReagendamento } from "@/lib/weather/risco";
import { celula, type CondicaoHoraria, type PrevisaoDoDia } from "@/lib/weather/tipos";
import { cfgTeste, distTeste, equipe, h, parada } from "../helpers/fabricas";

const DIA = "2026-11-26";
const comLimite = (id: string, lat: number, clima: LimitesClimaticos, over: Partial<Parada> = {}) =>
  parada(id, lat, 0, { requisitos: { ...REQUISITOS_VAZIOS, clima }, ...over });

/** Previsão de um dia inteiro para a célula de (0,0): chuva nas horas indicadas. */
function previsao(horasComChuva: number[], extra: Partial<CondicaoHoraria> = {}): PrevisaoDoDia {
  const horas: CondicaoHoraria[] = Array.from({ length: 24 }, (_, i) => ({
    hora: `${DIA}T${String(i).padStart(2, "0")}:00`,
    chuvaMmH: horasComChuva.includes(i) ? 5 : 0,
    ventoKmh: 10,
    rajadaKmh: 20,
    tempestade: false,
    tempC: 22,
    codigo: horasComChuva.includes(i) ? 63 : 1,
    ...extra,
  }));
  return {
    dia: DIA,
    provedor: "teste",
    passo: 0.1,
    celulas: { [celula({ lat: 0.01, lng: 0 }).chave]: horas },
    obtidaEm: new Date().toISOString(),
  };
}
const ctxCom = (prev: PrevisaoDoDia | null, cfg = {}) =>
  criarContexto({ ...cfgTeste, ...cfg }, distTeste, { clima: climaDaPrevisao(prev) });

describe("Open-Meteo", () => {
  const resposta = (codigo: number) => ({
    hourly: {
      time: [`${DIA}T10:00`, `${DIA}T11:00`],
      temperature_2m: [21, 22],
      precipitation: [0, 3.2],
      wind_speed_10m: [12, 30],
      wind_gusts_10m: [25, 55],
      weather_code: [1, codigo],
    },
  });

  it("converte a resposta (vários locais) e marca trovoada pelos códigos 95/96/99", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify([resposta(95), resposta(61)])));
    const r = await provedorOpenMeteo({ fetch }).previsaoHoraria(
      [
        { lat: -30, lng: -51.2 },
        { lat: -30.1, lng: -51.3 },
      ],
      DIA,
    );
    expect(r).toHaveLength(2);
    expect(r[0]![1]).toEqual({
      hora: `${DIA}T11:00`,
      chuvaMmH: 3.2,
      ventoKmh: 30,
      rajadaKmh: 55,
      tempestade: true,
      tempC: 22,
      codigo: 95,
    });
    expect(r[1]![1]!.tempestade).toBe(false);
    const url = new URL((fetch.mock.calls[0] as unknown as [string])[0]);
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(url.searchParams.get("latitude")).toBe("-30.0000,-30.1000");
    expect(url.searchParams.get("start_date")).toBe(DIA);
    expect(url.searchParams.get("apikey")).toBeNull();
  });

  it("um local devolve objeto (não lista); plano comercial envia apikey para a URL configurada", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(resposta(3))));
    const r = await provedorOpenMeteo({
      fetch,
      apiKey: "chave",
      urlBase: "https://customer-api.open-meteo.com",
    }).previsaoHoraria([{ lat: 1, lng: 2 }], DIA);
    expect(r).toHaveLength(1);
    const url = new URL((fetch.mock.calls[0] as unknown as [string])[0]);
    expect(url.host).toBe("customer-api.open-meteo.com");
    expect(url.searchParams.get("apikey")).toBe("chave");
  });
});

describe("previsão por área e hora", () => {
  it("pontos próximos caem na mesma célula; distantes, em células diferentes", () => {
    expect(celula({ lat: -30.031, lng: -51.21 }).chave).toBe(
      celula({ lat: -30.039, lng: -51.29 }).chave,
    );
    expect(celula({ lat: -30.031, lng: -51.21 }).chave).not.toBe(
      celula({ lat: -30.2, lng: -51.21 }).chave,
    );
    expect(
      celulasDosLocais(
        [
          { lat: -30.031, lng: -51.21 },
          { lat: -30.039, lng: -51.29 },
          { lat: -30.2, lng: -51.21 },
        ],
        0.1,
      ),
    ).toHaveLength(2);
  });

  it("devolve as horas que cobrem o serviço; sem previsão para o local, null", () => {
    const f = climaDaPrevisao(previsao([10]))!;
    const horas = f({ lat: 0.01, lng: 0 }, h("09:30"), h("10:30"));
    expect(horas!.map((x) => x.inicioMin)).toEqual([h("09:00"), h("10:00")]);
    expect(f({ lat: 5, lng: 5 }, h("09:00"), h("10:00"))).toBeNull();
    expect(minutosNoDia("2026-11-27T01:00", DIA)).toBe(1440 + 60);
  });

  it("pior caso do dia (para evidência)", () => {
    expect(
      piorCaso(
        previsao([8, 9], { tempestade: false }).celulas[celula({ lat: 0.01, lng: 0 }).chave]!,
      ),
    ).toMatchObject({ chuvaMmH: 5, rajadaKmh: 20, tempestade: false });
  });
});

describe("motor com previsão", () => {
  const v = comLimite("Poda", 0.01, { chuvaMmHMax: 1 });

  it("espera a chuva passar dentro do dia", () => {
    const ctx = ctxCom(previsao([8, 9, 10]));
    expect(primeiroHorarioComClima(v, h("08:03"), 30, ctx)).toBe(h("11:00"));
    const sim = simularRota(criarRecurso(equipe("A"), ctx.cfg), [v], ctx);
    expect(sim.passos[0]!.inicioMin).toBe(h("11:00"));
    expect(sim.esperaMin).toBeGreaterThan(170);
  });

  it("o otimizador agenda a nota sensível depois da chuva e a outra antes", () => {
    const outra = parada("Livre", 0.011, 0, { tempoMin: 120 });
    const r = programar({
      paradas: [v, outra],
      equipes: [equipe("A")],
      fixas: {},
      cfg: { ...cfgTeste, perfilId: "otimizado" },
      dist: distTeste,
      clima: climaDaPrevisao(previsao([8, 9])),
    });
    expect(r.rotas["A"]).toEqual(["Livre", "Poda"]);
    expect(r.naoAtendidas).toEqual([]);
  });

  it("chuva o dia todo: fica sem atribuição por restrição climática, com o horário previsto", () => {
    const r = programar({
      paradas: [v],
      equipes: [equipe("A")],
      fixas: {},
      cfg: { ...cfgTeste, perfilId: "otimizado" },
      dist: distTeste,
      clima: climaDaPrevisao(previsao([...Array(24).keys()])),
    });
    expect(r.naoAtendidas[0]).toMatchObject({
      idEquipamento: "Poda",
      motivo: "Restrição climática",
    });
    expect(r.naoAtendidas[0]!.detalhes![0]).toMatch(/chuva 5 mm\/h > 1/);
  });

  it("janela de horário limita a espera pelo clima", () => {
    const comJanela = comLimite(
      "J",
      0.01,
      { chuvaMmHMax: 1 },
      { janela: { inicioMin: h("08:00"), fimMin: h("09:30") } },
    );
    const ctx = ctxCom(previsao([8, 9, 10]));
    expect(primeiroHorarioComClima(comJanela, h("08:03"), 30, ctx)).toBeNull();
  });

  it("perfis originais também respeitam o clima (validação + reinserção)", () => {
    const r = programar({
      paradas: [v, parada("Livre", 0.011, 0)],
      equipes: [equipe("A")],
      fixas: {},
      cfg: cfgTeste,
      dist: distTeste,
      clima: climaDaPrevisao(previsao([...Array(24).keys()])),
    });
    expect(r.rotas["A"]).toEqual(["Livre"]);
    expect(r.naoAtendidas[0]!.motivo).toBe("Restrição climática");
  });
});

describe("risco em rotas já montadas e reagendamento", () => {
  const sensivel = comLimite("S", 0.01, { ventoKmhMax: 40 });
  const b1 = parada("B1", 0.012, 0, { tempoMin: 60 });
  const b2 = parada("B2", 0.013, 0, { tempoMin: 60 });
  const porId = new Map([sensivel, b1, b2].map((p) => [p.id, p]));
  const rotas = { A: ["S", "B1", "B2"] };
  /** Vento forte das 8h às 10h; depois calmo. */
  const ventania = (): PrevisaoDoDia => {
    const p = previsao([]);
    const horas = Object.values(p.celulas)[0]!;
    horas.forEach((x, i) => (x.ventoKmh = i >= 8 && i < 10 ? 60 : 10));
    return p;
  };

  it("aponta a nota agendada em horário com previsão fora do limite", () => {
    // janela curta (08:00–09:30): não dá para esperar a ventania passar → risco
    const curta = comLimite(
      "C",
      0.01,
      { ventoKmhMax: 40 },
      { janela: { inicioMin: h("08:00"), fimMin: h("09:30") } },
    );
    const mapa = new Map([curta, b1].map((p) => [p.id, p]));
    const riscos = avaliarRiscoClimatico(
      { A: ["C", "B1"] },
      mapa,
      [equipe("A")],
      ctxCom(ventania()),
    );
    expect(riscos).toHaveLength(1);
    expect(riscos[0]).toMatchObject({ visitaId: "C", equipeId: "A" });
    expect(riscos[0]!.mensagem).toMatch(/vento 60 km\/h > 40/);
  });

  it("proposta reinsere só a nota em risco e preserva a ordem das demais", () => {
    const ctx = ctxCom(ventania());
    const riscos = [{ visitaId: "S", equipeId: "A", mensagem: "vento" }];
    const p = proporReagendamento({
      rotas,
      paradas: porId,
      equipes: [equipe("A")],
      riscos,
      cfg: { ...cfgTeste, perfilId: "otimizado" },
      dist: distTeste,
      ctx,
    });
    const ordem = p.rotas["A"]!;
    expect(ordem.filter((id) => id !== "S")).toEqual(["B1", "B2"]);
    expect(ordem).toContain("S");
    expect(p.movimentos).toEqual([{ visitaId: "S", de: "A", para: "A" }]);
    // S foi para depois da ventania
    const sim = simularRota(
      criarRecurso(equipe("A"), ctx.cfg),
      ordem.map((id) => porId.get(id)!),
      ctx,
    );
    expect(sim.passos.find((x) => x.visita.id === "S")!.inicioMin).toBeGreaterThanOrEqual(
      h("10:00"),
    );
  });

  it("sem previsão, não há risco a apontar", () => {
    expect(avaliarRiscoClimatico(rotas, porId, [equipe("A")], ctxCom(null))).toEqual([]);
  });
});
