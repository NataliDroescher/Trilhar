import { describe, expect, it } from "vitest";
import {
  aplicarAjustes,
  AJUSTES_VAZIOS,
  chaveDesvio,
  trechosComBloqueio,
  type BloqueioViagem,
} from "@/lib/travel/ajustes";
import { classificarInterdicao, lerBloqueiosKml } from "@/lib/travel/bloqueiosKml";
import { areaParaPoligonos, pontoNaArea } from "@/lib/travel/geometria";
import { provedorOrs } from "@/lib/travel/provedores";
import type { ViagemFn } from "@/lib/scheduling/modelo";

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>CRBM</name>
<Folder><name>Bloqueio total</name>
  <Placemark><name>ERS-122 km 30</name><description><![CDATA[Queda de barreira<br>sem previsão]]></description>
    <Point><coordinates>-51.10,-29.50,0</coordinates></Point></Placemark>
  <Placemark><name>BR-116 ponte</name>
    <LineString><coordinates>-51.0,-29.0,0 -51.0,-29.1,0</coordinates></LineString></Placemark>
</Folder>
<Folder><name>Bloqueio parcial</name>
  <Placemark><name>RS-020 meia pista</name><Point><coordinates>-50.9,-29.6</coordinates></Point></Placemark>
</Folder>
<Folder><name>Liberados</name>
  <Placemark><name>RS-240</name><Point><coordinates>-51.3,-29.6</coordinates></Point></Placemark>
</Folder>
</Document></kml>`;

describe("mapa de interdições (KML)", () => {
  it("lê pontos e linhas, classifica por pasta e ignora liberados", () => {
    const b = lerBloqueiosKml(KML, { fonte: "rs" });
    expect(b.map((x) => [x.tipo, x.area.tipo])).toEqual([
      ["bloqueio", "circulo"],
      ["bloqueio", "via"],
      ["lentidao", "circulo"],
    ]);
    expect(b[0]!.descricao).toContain("Queda de barreira sem previsão");
    expect(b.every((x) => x.origem === "automatico" && x.ativo)).toBe(true);
  });
  it("classifica pelo texto", () => {
    expect(classificarInterdicao("Bloqueio total - ponte caída")).toBe("bloqueio");
    expect(classificarInterdicao("Pare e siga")).toBe("lentidao");
    expect(classificarInterdicao("Trecho liberado")).toBe("liberado");
  });
});

describe("desvio real", () => {
  const base: ViagemFn = () => ({ km: 10, min: 20 });
  const bloqueio: BloqueioViagem = {
    id: "b",
    descricao: "Ponte",
    ativo: true,
    tipo: "bloqueio",
    area: { tipo: "circulo", centro: { lat: 0, lng: 0.05 }, raioKm: 0.5 },
    inicio: "2000-01-01T00:00",
    fim: "2999-12-31T23:59",
  };
  const a = { lat: 0, lng: 0 };
  const b = { lat: 0, lng: 0.1 };
  const ajustes = { ...AJUSTES_VAZIOS, bloqueios: [bloqueio] };
  const dia = new Date(2026, 11, 22);

  it("sem desvio calculado usa a estimativa; com ele, a rota real", () => {
    const est = aplicarAjustes(base, ajustes, dia)(a, b, 600);
    expect(est.min).toBe(35);
    expect(est.ajustes?.[0]).toMatch(/estimado/);
    const real = aplicarAjustes(
      base,
      ajustes,
      dia,
      new Map([[chaveDesvio(a, b), { km: 18, min: 31 }]]),
    )(a, b, 600);
    expect(real).toMatchObject({ km: 18, min: 31 });
    expect(real.ajustes?.[0]).toMatch(/Desvio real/);
  });

  it("aponta só os trechos que atravessam um bloqueio", () => {
    const t = trechosComBloqueio(
      [
        [a, b, 600],
        [a, { lat: 0.1, lng: 0 }, 600],
        [a, { lat: 0, lng: 0.05 }, 600], // termina dentro: inacessível, não é desvio
      ],
      ajustes,
      dia,
    );
    expect(t).toEqual([{ a, b }]);
  });

  it("converte áreas em polígonos fechados", () => {
    const [c] = areaParaPoligonos(bloqueio.area);
    expect(c!.length).toBe(17);
    expect(c![0]).toEqual(c![16]);
    const via = areaParaPoligonos({ tipo: "via", pontos: [a, b], larguraM: 100 });
    expect(via).toHaveLength(1);
    // o meio da via está dentro do retângulo
    expect(
      pontoNaArea(
        { lat: 0, lng: 0.05 },
        { tipo: "poligono", pontos: via[0]!.map(([lng, lat]) => ({ lat, lng })) },
      ),
    ).toBe(true);
  });

  it("ORS: envia avoid_polygons e lê km/min do resumo", async () => {
    let corpo: { options?: { avoid_polygons?: { type: string; coordinates: unknown[] } } } = {};
    const ors = provedorOrs({
      apiKey: "k",
      fetch: (async (_u: string, init?: RequestInit) => {
        corpo = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: {
                  coordinates: [
                    [0, 0],
                    [0.1, 0],
                  ],
                },
                properties: { summary: { distance: 18000, duration: 1860 } },
              },
            ],
          }),
        );
      }) as typeof fetch,
    });
    const d = await ors.desvio!(a, b, areaParaPoligonos(bloqueio.area));
    expect(d).toEqual({ km: 18, min: 31 });
    expect(corpo.options?.avoid_polygons?.type).toBe("MultiPolygon");
    expect(corpo.options?.avoid_polygons?.coordinates).toHaveLength(1);
  });
});
