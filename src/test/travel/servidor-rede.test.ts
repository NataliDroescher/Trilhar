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
/** Ponto que o serviço "não consegue" calcular (simula erro do ORS no meio da roteirização). */
const problematico = { lat: -30.09, lng: -51.29 };

describe("serviço de matrizes com rede/serviço instável", () => {
  let pasta = "";
  let chamadas = 0;

  beforeAll(async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "viagem-rede-"));
    vi.stubEnv("TRAVEL_CACHE_DIR", pasta);
    vi.stubEnv("ORS_API_KEY", "chave-teste");
    vi.stubEnv("ORS_MATRIZ_POR_DIA", "100");
    vi.stubEnv("TRAVEL_PROVIDER", "ors");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        chamadas++;
        await new Promise((r) => setTimeout(r, 20));
        const corpo = JSON.parse(init.body as string) as {
          locations: [number, number][];
          sources: number[];
          destinations: number[];
        };
        if (corpo.locations.some(([lng]) => lng === problematico.lng))
          return new Response("erro interno", { status: 400 });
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

  it("duas roteirizações ao mesmo tempo consultam o serviço uma vez só e o cache fica íntegro", async () => {
    const { matrizServidor } = await import("@/server/viagem");
    const [a, b] = await Promise.all([
      matrizServidor("ors", pontos),
      matrizServidor("ors", pontos),
    ]);
    expect(chamadas).toBe(1);
    expect(a.requisicoes + b.requisicoes).toBe(1);
    expect(b.matriz.km).toEqual(a.matriz.km);
    const cache = JSON.parse(await readFile(path.join(pasta, "pares-ors.json"), "utf8")) as object;
    expect(Object.keys(cache)).toHaveLength(6);
  });

  it("erro do serviço no meio não derruba tudo: devolve o que há no cache e avisa", async () => {
    const { matrizServidor } = await import("@/server/viagem");
    const r = await matrizServidor("ors", [...pontos, problematico]);
    expect(r.aviso).toMatch(/OpenRouteService respondeu 400/);
    expect(r.aviso).toMatch(/6 de 12 trechos vieram do cache/);
    expect(r.matriz.km[0]![1]).toBe(1);
    expect(r.matriz.km[0]![3]).toBeNull();
  });
});
