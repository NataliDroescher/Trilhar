import { describe, expect, it } from "vitest";
import { criarLocalizador, identificarBairro } from "@/lib/territorio/localizador";
import { bairroNominatim, identificarMunicipio, municipiosIbge } from "@/lib/territorio/fontes";

const quadrado = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

describe("localizador por polígono", () => {
  const loc = criarLocalizador(
    {
      features: [
        {
          properties: { CD_BAIRRO: "1", NM_BAIRRO: "Centro" },
          // com um buraco no meio
          geometry: {
            type: "Polygon",
            coordinates: [quadrado(0, 0, 1, 1), quadrado(0.4, 0.4, 0.6, 0.6)],
          },
        },
        {
          properties: { CD_BAIRRO: "2", NM_BAIRRO: "Ilhas" },
          geometry: {
            type: "MultiPolygon",
            coordinates: [[quadrado(2, 0, 3, 1)], [quadrado(4, 0, 5, 1)]],
          },
        },
        { properties: { NM_BAIRRO: "Sem geometria" }, geometry: null },
      ],
    },
    identificarBairro,
  );
  it("acha o bairro e respeita buracos e multipolígonos", () => {
    expect(loc.tamanho).toBe(2);
    expect(loc.localizar({ lat: 0.2, lng: 0.2 })?.nome).toBe("Centro");
    expect(loc.localizar({ lat: 0.5, lng: 0.5 })).toBeNull();
    expect(loc.localizar({ lat: 0.5, lng: 4.5 })).toEqual({ codigo: "2", nome: "Ilhas" });
    expect(loc.localizar({ lat: 5, lng: 5 })).toBeNull();
  });
});

describe("fontes gratuitas", () => {
  it("IBGE: junta a malha de municípios com os nomes", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(u);
      if (u.includes("/malhas/"))
        return new Response(
          JSON.stringify({
            type: "FeatureCollection",
            features: [
              {
                properties: { codarea: "4314902" },
                geometry: { type: "Polygon", coordinates: [quadrado(-52, -31, -50, -29)] },
              },
            ],
          }),
        );
      return new Response(JSON.stringify([{ id: 4314902, nome: "Porto Alegre" }]));
    }) as typeof fetch;
    const geo = await municipiosIbge("43", { fetch: f });
    expect(urls.some((u) => u.includes("/api/v3/malhas/estados/43?intrarregiao=municipio"))).toBe(
      true,
    );
    const loc = criarLocalizador(geo, identificarMunicipio);
    expect(loc.localizar({ lat: -30, lng: -51 })).toEqual({
      codigo: "4314902",
      nome: "Porto Alegre",
    });
  });

  it("OpenStreetMap: bairro do endereço e identificação do app", async () => {
    let ua = "";
    const f = (async (_u: string, init?: RequestInit) => {
      ua = new Headers(init?.headers).get("User-Agent") ?? "";
      return new Response(JSON.stringify({ address: { suburb: "Moinhos de Vento" } }));
    }) as typeof fetch;
    expect(await bairroNominatim({ lat: -30.02, lng: -51.2 }, { fetch: f })).toEqual({
      codigo: "",
      nome: "Moinhos de Vento",
    });
    expect(ua).toMatch(/Trilhar/);
  });
});
