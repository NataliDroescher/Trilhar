// @vitest-environment node
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const pontos = [
  { lat: -30.0, lng: -51.2 },
  { lat: -30.01, lng: -51.2 },
  { lat: -30.02, lng: -51.21 },
];

describe("serviço de matrizes no servidor", () => {
  let pasta = "";
  const chamadas: string[] = [];

  beforeAll(async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "viagem-"));
    vi.stubEnv("TRAVEL_CACHE_DIR", pasta);
    vi.stubEnv("ORS_API_KEY", "chave-teste");
    vi.stubEnv("ORS_MATRIZ_POR_DIA", "1");
    vi.stubEnv("OSRM_URL", "");
    vi.stubEnv("TRAVEL_PROVIDER", "ors");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push(url);
        // Falso geográfico: 1 km e 1 min por 0,01 grau de diferença de latitude.
        const corpo = JSON.parse(init.body as string) as {
          locations: [number, number][];
          sources: number[];
          destinations: number[];
        };
        const lat = (i: number) => corpo.locations[i]![1];
        const m = (f: number) =>
          corpo.sources.map((s) =>
            corpo.destinations.map((d) => Math.round(Math.abs(lat(s) - lat(d)) * 100 * f)),
          );
        return new Response(JSON.stringify({ distances: m(1), durations: m(60) }));
      }),
    );
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await rm(pasta, { recursive: true, force: true });
  });

  it("informa os provedores configurados e o padrão", async () => {
    const { infoViagem } = await import("@/server/viagem");
    const info = await infoViagem();
    expect(info.padrao).toBe("ors");
    expect(info.provedores.find((p) => p.id === "osrm")?.configurado).toBe(false);
    expect(info.cotaOrsRestante).toBe(1);
  });

  it("consulta o ORS uma vez, grava cache e cota no disco e reaproveita depois", async () => {
    const { matrizServidor } = await import("@/server/viagem");
    const r1 = await matrizServidor("ors", pontos);
    expect(r1.requisicoes).toBe(1);
    expect(r1.matriz.min[0]![2]).toBe(2);
    expect(r1.matriz.km[2]![1]).toBe(1);
    expect(chamadas).toHaveLength(1);
    const cache = JSON.parse(await readFile(path.join(pasta, "pares-ors.json"), "utf8")) as Record<
      string,
      unknown
    >;
    expect(Object.keys(cache)).toHaveLength(6);
    expect(JSON.parse(await readFile(path.join(pasta, "cota-ors.json"), "utf8"))).toMatchObject({
      usadas: 1,
    });

    const r2 = await matrizServidor("ors", pontos);
    expect(r2.requisicoes).toBe(0);
    expect(r2.paresDoCache).toBe(6);
    expect(chamadas).toHaveLength(1);
  });

  it("com a cota diária esgotada, devolve o que há no cache e avisa", async () => {
    const { matrizServidor } = await import("@/server/viagem");
    const r = await matrizServidor("ors", [...pontos, { lat: -30.05, lng: -51.3 }]);
    expect(r.aviso).toMatch(/Cota diária esgotada/);
    expect(r.matriz.km[0]![1]).not.toBeNull();
    expect(r.matriz.km[0]![3]).toBeNull();
    expect(chamadas).toHaveLength(1);
  });
});
