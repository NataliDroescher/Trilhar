import { describe, expect, it } from "vitest";
import { areasDeChuva, faixaHoras } from "@/lib/weather/areasChuva";
import { celula, type CondicaoHoraria, type PrevisaoDoDia } from "@/lib/weather/tipos";

const DIA = "2026-12-03";
const hora = (h: number, chuvaMmH: number, tempestade = false): CondicaoHoraria => ({
  hora: `${DIA}T${String(h).padStart(2, "0")}:00`,
  chuvaMmH,
  ventoKmh: 10,
  rajadaKmh: 20,
  tempestade,
  tempC: 22,
  codigo: tempestade ? 95 : 61,
});
const dia = (chuva: Record<number, number>, tempestadeAs?: number) =>
  Array.from({ length: 24 }, (_, h) => hora(h, chuva[h] ?? 0, h === tempestadeAs));

const seca = { lat: -30.03, lng: -51.21 };
const chuvosa = { lat: -29.55, lng: -51.05 };
const temporal = { lat: -29.15, lng: -51.18 };
const noite = { lat: -28.95, lng: -51.55 };
const previsao: PrevisaoDoDia = {
  dia: DIA,
  provedor: "teste",
  passo: 0.1,
  obtidaEm: new Date().toISOString(),
  celulas: {
    [celula(seca).chave]: dia({}),
    [celula(chuvosa).chave]: dia({ 13: 0.6, 14: 3.2, 15: 1.1 }),
    [celula(temporal).chave]: dia({ 10: 0.4 }, 16),
    [celula(noite).chave]: dia({ 21: 8 }), // só fora do horário de trabalho
  },
};
// trabalho das 08:00 às 17:00
const base = { previsao, inicioMin: 8 * 60, fimMin: 17 * 60 };

describe("áreas de chuva no mapa", () => {
  it("só áreas com notas roteirizadas e chuva no horário de trabalho, com o pior momento", () => {
    const areas = areasDeChuva({ ...base, locais: [seca, chuvosa, chuvosa, temporal, noite] });
    expect(areas.map((a) => a.chave).sort()).toEqual(
      [celula(chuvosa).chave, celula(temporal).chave].sort(),
    );
    const c = areas.find((a) => a.chave === celula(chuvosa).chave)!;
    expect(c.nivel).toBe("moderada");
    expect(c.maxMmH).toBe(3.2);
    expect(c.horas).toEqual(["13:00", "14:00", "15:00"]);
    expect(c.notas).toBe(2);
    expect(faixaHoras(c.horas)).toBe("das 13:00 às 16:00");
    const t = areas.find((a) => a.chave === celula(temporal).chave)!;
    expect(t.nivel).toBe("tempestade");
    expect(t.tempestade).toBe(true);
    // a área fica dentro de um quadrado de 0,1°
    expect(t.limites[1][0] - t.limites[0][0]).toBeCloseTo(0.1, 9);
    expect(t.limites[0][0]).toBeLessThanOrEqual(temporal.lat);
    expect(t.limites[1][0]).toBeGreaterThan(temporal.lat);
  });

  it("área sem notas roteirizadas não aparece", () => {
    expect(areasDeChuva({ ...base, locais: [seca] })).toEqual([]);
    expect(areasDeChuva({ ...base, previsao: null, locais: [chuvosa] })).toEqual([]);
  });

  it("chovendo agora: a previsão da hora atual indica chuva (só no dia de hoje)", () => {
    const [a] = areasDeChuva({ ...base, locais: [chuvosa], agoraMin: 14 * 60 + 20 });
    expect(a!.chovendoAgora).toBe(true);
    const [b] = areasDeChuva({ ...base, locais: [chuvosa], agoraMin: 9 * 60 });
    expect(b!.chovendoAgora).toBe(false);
    // à noite: chove agora, mesmo fora do horário de trabalho
    const [n] = areasDeChuva({ ...base, locais: [noite], agoraMin: 21 * 60 + 5 });
    expect(n!.chovendoAgora).toBe(true);
  });
});
