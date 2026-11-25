// @vitest-environment node
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const DIA = "2026-06-10"; // passado: não expira no cache

function resposta(n: number) {
  const um = {
    hourly: {
      time: Array.from({ length: 24 }, (_, i) => `${DIA}T${String(i).padStart(2, "0")}:00`),
      temperature_2m: Array.from({ length: 24 }, (_, i) => 10 + i / 2),
      precipitation: Array.from({ length: 24 }, (_, i) => (i === 15 ? 4 : 0)),
      wind_speed_10m: Array(24).fill(12),
      wind_gusts_10m: Array.from({ length: 24 }, (_, i) => (i === 15 ? 70 : 25)),
      weather_code: Array.from({ length: 24 }, (_, i) => (i === 15 ? 95 : 1)),
    },
  };
  return n === 1 ? um : Array(n).fill(um);
}

describe("serviço de clima no servidor", () => {
  let pasta = "";
  const chamadas: string[] = [];

  beforeAll(async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "clima-"));
    vi.stubEnv("CLIMA_CACHE_DIR", path.join(pasta, "cache"));
    vi.stubEnv("DADOS_DIR", path.join(pasta, "dados"));
    vi.stubEnv("OPEN_METEO_POR_DIA", "100");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        chamadas.push(url);
        const n = new URL(url).searchParams.get("latitude")!.split(",").length;
        return new Response(JSON.stringify(resposta(n)));
      }),
    );
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await rm(pasta, { recursive: true, force: true });
  });

  it("consulta uma vez por área (célula) e depois responde do cache", async () => {
    const { previsaoServidor } = await import("@/server/clima");
    const locais = [
      { lat: -30.031, lng: -51.21 },
      { lat: -30.039, lng: -51.29 }, // mesma célula da anterior
      { lat: -30.25, lng: -51.21 },
    ];
    const p1 = await previsaoServidor(locais, DIA);
    expect(Object.keys(p1.celulas)).toHaveLength(2);
    expect(chamadas).toHaveLength(1);
    expect(new URL(chamadas[0]!).searchParams.get("latitude")!.split(",")).toHaveLength(2);
    const p2 = await previsaoServidor(locais, DIA);
    expect(chamadas).toHaveLength(1);
    expect(p2.celulas).toEqual(p1.celulas);
    const cota = JSON.parse(await readFile(path.join(pasta, "cache", "cota-clima.json"), "utf8"));
    expect(cota.usadas).toBe(2); // cada local conta como uma chamada
  });

  it("evidência: com horário guarda a hora; só com data guarda o pior caso do dia", async () => {
    const { registrarEvidencia, listarEvidencias } = await import("@/server/clima");
    const porHora = await registrarEvidencia("N1", { lat: -30.031, lng: -51.21 }, `${DIA}T09:40`);
    expect(porHora).toMatchObject({
      tipo: "hora",
      condicao: { chuvaMmH: 0, rajadaKmh: 25, tempestade: false, tempMinC: 14.5 },
    });
    const porDia = await registrarEvidencia("N2", { lat: -30.031, lng: -51.21 }, DIA);
    expect(porDia).toMatchObject({
      tipo: "dia",
      condicao: { chuvaMmH: 4, rajadaKmh: 70, tempestade: true, tempMinC: 10, tempMaxC: 21.5 },
    });
    await registrarEvidencia("N1", { lat: -30.031, lng: -51.21 }, `${DIA}T15:10`); // substitui
    const lista = await listarEvidencias();
    expect(lista.map((e) => e.notaId).sort()).toEqual(["N1", "N2"]);
    expect(lista.find((e) => e.notaId === "N1")!.condicao.tempestade).toBe(true);
  });

  it("WEATHER_PROVIDER=nenhum desliga a consulta com aviso", async () => {
    vi.stubEnv("WEATHER_PROVIDER", "nenhum");
    const { previsaoServidor } = await import("@/server/clima");
    const p = await previsaoServidor([{ lat: 0, lng: 0 }], DIA);
    expect(p.aviso).toMatch(/Nenhum provedor/);
    vi.stubEnv("WEATHER_PROVIDER", "open_meteo");
  });
});
