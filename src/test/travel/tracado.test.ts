import { describe, expect, it, vi } from "vitest";
import type { LatLng } from "@/lib/domain/types";
import { provedorOrs, provedorOsrm } from "@/lib/travel/provedores";
import type { TravelTimeProvider } from "@/lib/travel/tipos";
import { chaveTracado, dividirEmTrechos, tracarRota } from "@/lib/travel/tracado";

const p = (lat: number, lng = 0): LatLng => ({ lat, lng });

describe("traçado das rotas", () => {
  it("divide o traçado em um trecho por perna, sempre para frente", () => {
    // "rua" que vai de 0 a 0,03 passando por pontos intermediários
    const tracado = [p(0), p(0.005), p(0.01), p(0.015), p(0.02), p(0.025), p(0.03)];
    const trechos = dividirEmTrechos(tracado, [p(0), p(0.01), p(0.03)]);
    expect(trechos).toHaveLength(2);
    expect(trechos[0]).toEqual([p(0), p(0), p(0.005), p(0.01), p(0.01)]);
    expect(trechos[1]![0]).toEqual(p(0.01));
    expect(trechos[1]![trechos[1]!.length - 1]).toEqual(p(0.03));
  });

  it("rota com mais pontos que o limite é pedida em partes encadeadas", async () => {
    const partes: number[] = [];
    const prov: TravelTimeProvider = {
      id: "ors",
      nome: "falso",
      blocoMaximo: 10,
      maxPontosRota: 3,
      calcular: async () => ({ km: [], min: [] }),
      tracado: async (pts) => {
        partes.push(pts.length);
        return pts;
      },
    };
    const pontos = [p(0), p(1), p(2), p(3), p(4), p(5)];
    const g = await tracarRota(prov, pontos);
    expect(partes).toEqual([3, 3, 2]);
    expect(g).toEqual(pontos); // sem repetir o ponto de emenda
  });

  it("a chave do cache muda com a ordem das paradas", () => {
    expect(chaveTracado("ors", [p(0), p(1)])).not.toBe(chaveTracado("ors", [p(1), p(0)]));
  });

  it("ORS: lê o GeoJSON de directions", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            features: [
              {
                geometry: {
                  coordinates: [
                    [-51.2, -30],
                    [-51.21, -30.005],
                    [-51.22, -30.01],
                  ],
                },
              },
            ],
          }),
        ),
    );
    const g = await provedorOrs({ apiKey: "k", fetch }).tracado!([
      p(-30, -51.2),
      p(-30.01, -51.22),
    ]);
    expect(g).toEqual([p(-30, -51.2), p(-30.005, -51.21), p(-30.01, -51.22)]);
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe(
      "https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson",
    );
    // pontos fora da malha viária (ex.: base numa ilha) são encaixados na rua mais próxima
    const corpo = JSON.parse(
      (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(corpo.radiuses).toEqual([-1, -1]);
  });

  it("OSRM: lê a geometria de /route", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: "Ok",
            routes: [
              {
                geometry: {
                  coordinates: [
                    [-51.2, -30],
                    [-51.22, -30.01],
                  ],
                },
              },
            ],
          }),
        ),
    );
    const g = await provedorOsrm({ url: "http://localhost:5000", fetch }).tracado!([
      p(-30, -51.2),
      p(-30.01, -51.22),
    ]);
    expect(g).toEqual([p(-30, -51.2), p(-30.01, -51.22)]);
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toContain("/route/v1/driving/");
  });
});
