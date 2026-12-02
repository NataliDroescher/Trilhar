import { describe, expect, it, vi } from "vitest";
import type { LatLng } from "@/lib/domain/types";
import { programar } from "@/lib/scheduling";
import {
  AJUSTES_VAZIOS,
  aplicarAjustes,
  folgaPorSla,
  type AjustesViagem,
} from "@/lib/travel/ajustes";
import { consultarMatriz } from "@/lib/travel/consulta";
import { pontoNaArea, trajetoCruzaArea, type Area } from "@/lib/travel/geometria";
import { LimitadorCota } from "@/lib/travel/limitador";
import { cacheEmMemoria, calcularMatriz } from "@/lib/travel/matriz";
import {
  ErroCota,
  provedorLinhaRetaMatriz,
  provedorOrs,
  provedorOsrm,
} from "@/lib/travel/provedores";
import { particionar, type TravelTimeProvider } from "@/lib/travel/tipos";
import { cfgTeste, distTeste, equipe, h, parada } from "../helpers/fabricas";

const viagemFixa =
  (min = 10, km = 5) =>
  () => ({ km, min });
const dia = new Date(2026, 10, 26); // quinta-feira
const circulo = (lat: number, lng: number, raioKm: number): Area => ({
  tipo: "circulo",
  centro: { lat, lng },
  raioKm,
});
const ajustes = (over: Partial<AjustesViagem>): AjustesViagem => ({ ...AJUSTES_VAZIOS, ...over });

describe("geometria", () => {
  const quadrado: Area = {
    tipo: "poligono",
    pontos: [
      { lat: 0, lng: 0 },
      { lat: 0, lng: 1 },
      { lat: 1, lng: 1 },
      { lat: 1, lng: 0 },
    ],
  };
  it("ponto em círculo, polígono e via", () => {
    expect(pontoNaArea({ lat: 0.001, lng: 0 }, circulo(0, 0, 1))).toBe(true);
    expect(pontoNaArea({ lat: 0.05, lng: 0 }, circulo(0, 0, 1))).toBe(false);
    expect(pontoNaArea({ lat: 0.5, lng: 0.5 }, quadrado)).toBe(true);
    expect(pontoNaArea({ lat: 1.5, lng: 0.5 }, quadrado)).toBe(false);
    const via: Area = {
      tipo: "via",
      pontos: [
        { lat: 0, lng: -1 },
        { lat: 0, lng: 1 },
      ],
      larguraM: 100,
    };
    expect(pontoNaArea({ lat: 0.0003, lng: 0 }, via)).toBe(true); // ~33 m da via
    expect(pontoNaArea({ lat: 0.01, lng: 0 }, via)).toBe(false); // ~1,1 km
  });
  it("trajeto que atravessa a área", () => {
    expect(trajetoCruzaArea({ lat: -0.1, lng: 0 }, { lat: 0.1, lng: 0 }, circulo(0, 0, 1))).toBe(
      true,
    );
    expect(
      trajetoCruzaArea({ lat: -0.1, lng: 0.5 }, { lat: 0.1, lng: 0.5 }, circulo(0, 0, 1)),
    ).toBe(false);
  });
});

describe("ajustes de viagem", () => {
  const a: LatLng = { lat: 0, lng: 0 };
  const b: LatLng = { lat: 0.05, lng: 0 };

  it("sem ajustes devolve a própria função-base", () => {
    const base = viagemFixa();
    expect(aplicarAjustes(base, AJUSTES_VAZIOS, dia)).toBe(base);
  });

  it("multiplicador de pico vale só na faixa, no dia e na região", () => {
    const f = aplicarAjustes(
      viagemFixa(10),
      ajustes({
        multiplicadores: [
          {
            id: "1",
            nome: "Pico tarde",
            ativo: true,
            area: circulo(0.05, 0, 1),
            diasSemana: [4],
            inicio: "17:00",
            fim: "19:00",
            fator: 1.4,
          },
        ],
      }),
      dia,
    );
    expect(f(a, b, h("17:30")).min).toBeCloseTo(14);
    expect(f(a, b, h("17:30")).ajustes).toEqual(["Pico tarde ×1,4"]);
    expect(f(a, b, h("10:00")).min).toBe(10);
    expect(f(a, { lat: 1, lng: 1 }, h("17:30")).min).toBe(10); // fora da região
    const sexta = aplicarAjustes(
      viagemFixa(10),
      ajustes({
        multiplicadores: [
          {
            id: "1",
            nome: "Pico",
            ativo: true,
            area: null,
            diasSemana: [5],
            inicio: "17:00",
            fim: "19:00",
            fator: 1.4,
          },
        ],
      }),
      dia,
    );
    expect(sexta(a, b, h("17:30")).min).toBe(10);
  });

  it("bloqueio no destino torna o acesso impossível; atravessar soma o desvio; fora do período não vale", () => {
    const bl = {
      id: "b",
      descricao: "Obra na ponte",
      ativo: true,
      tipo: "bloqueio" as const,
      area: circulo(0.05, 0, 0.5),
      inicio: "2026-11-26T08:00",
      fim: "2026-11-26T12:00",
      desvioMin: 20,
    };
    const f = aplicarAjustes(viagemFixa(10), ajustes({ bloqueios: [bl] }), dia);
    expect(f(a, b, h("09:00")).bloqueio).toBe("Obra na ponte");
    expect(f(a, { lat: 0.1, lng: 0 }, h("09:00")).min).toBe(30); // atravessa
    expect(f(a, b, h("13:00")).bloqueio).toBeUndefined();
  });

  it("lentidão multiplica e zona de risco soma penalidade", () => {
    const f = aplicarAjustes(
      viagemFixa(10),
      ajustes({
        bloqueios: [
          {
            id: "l",
            descricao: "Evento",
            ativo: true,
            tipo: "lentidao",
            area: circulo(0.025, 0, 0.5),
            inicio: "2026-11-26T00:00",
            fim: "2026-11-27T00:00",
            fator: 2,
          },
        ],
        zonasRisco: [
          {
            id: "z",
            nome: "Área de risco",
            ativo: true,
            area: circulo(0.05, 0, 0.5),
            penalidadeMin: 7,
          },
        ],
      }),
      dia,
    );
    const r = f(a, b, h("09:00"));
    expect(r.min).toBe(27);
    expect(r.ajustes).toEqual(["Lentidão: Evento", "Zona de risco: Área de risco (+7 min)"]);
  });

  it("folga de SLA só para prazo próximo", () => {
    const agora = new Date(2026, 10, 25, 18);
    const folga = folgaPorSla({ horasAntesDoPrazo: 24, folgaMin: 15 }, agora);
    expect(folga(parada("P", 0, 0, { prazo: new Date(2026, 10, 26, 12) }))).toBe(15);
    expect(folga(parada("P", 0, 0, { prazo: new Date(2026, 10, 30) }))).toBe(0);
    expect(folga(parada("P", 0, 0))).toBe(0);
  });
});

describe("matriz em blocos com cache", () => {
  const pontos = Array.from({ length: 7 }, (_, i) => ({ lat: i * 0.01, lng: 0 }));
  const falso = (bloco: number) => {
    const chamadas: [number, number][] = [];
    const p: TravelTimeProvider = {
      id: "ors",
      nome: "falso",
      blocoMaximo: bloco,
      calcular: async (o, d) => {
        chamadas.push([o.length, d.length]);
        return provedorLinhaRetaMatriz(1, 60).calcular(o, d);
      },
    };
    return { p, chamadas };
  };

  it("particiona respeitando o tamanho máximo", () => {
    expect(particionar(7, 3)).toEqual([[0, 1, 2], [3, 4, 5], [6]]);
  });

  it("divide em blocos e depois responde tudo do cache", async () => {
    const { p, chamadas } = falso(3);
    const cache = cacheEmMemoria();
    const r1 = await calcularMatriz(pontos, p, cache);
    // 3 × 3 blocos, menos o bloco [6] × [6], que só tem a diagonal (nada a consultar)
    expect(r1.requisicoes).toBe(8);
    expect(chamadas.every(([o, d]) => o <= 3 && d <= 3)).toBe(true);
    expect(cache.tamanho()).toBe(42);
    const r2 = await calcularMatriz(pontos, p, cache);
    expect(r2.requisicoes).toBe(0);
    expect(r2.paresDoCache).toBe(42);
    expect(r2.matriz.km).toEqual(r1.matriz.km);
  });

  it("busca só o que falta quando entra um ponto novo", async () => {
    const { p, chamadas } = falso(10);
    const cache = cacheEmMemoria();
    await calcularMatriz(pontos, p, cache);
    chamadas.length = 0;
    const r = await calcularMatriz([...pontos, { lat: 1, lng: 1 }], p, cache);
    expect(r.paresNovos).toBe(14);
    expect(r.requisicoes).toBe(1);
  });

  it("consulta da matriz cai na linha reta para pontos ausentes", async () => {
    const { p } = falso(10);
    const { matriz } = await calcularMatriz(pontos.slice(0, 2), p, cacheEmMemoria());
    const reserva = vi.fn(() => ({ km: 99, min: 99 }));
    const c = consultarMatriz(matriz, reserva);
    expect(c.viagem(pontos[0]!, pontos[1]!, 0).km).toBeCloseTo(1.11, 1);
    expect(c.viagem(pontos[0]!, { lat: 5, lng: 5 }, 0).km).toBe(99);
    expect(c.faltantes()).toBe(1);
  });
});

describe("limitador de cota", () => {
  it("espera no limite por minuto e recusa ao esgotar o dia", async () => {
    let t = new Date(2026, 10, 25, 10).getTime();
    const dormiu: number[] = [];
    const lim = new LimitadorCota(
      2,
      3,
      { dia: "", usadas: 0 },
      () => t,
      async (ms) => {
        dormiu.push(ms);
        t += ms;
      },
    );
    await lim.consumir();
    await lim.consumir();
    await lim.consumir(); // 3ª no mesmo minuto: espera
    expect(dormiu.length).toBe(1);
    expect(lim.restantesHoje()).toBe(0);
    await expect(lim.consumir()).rejects.toBeInstanceOf(ErroCota);
    t += 24 * 3_600_000; // dia seguinte
    await expect(lim.consumir()).resolves.toBeUndefined();
  });
});

describe("provedores remotos (fetch falso)", () => {
  const o = [{ lat: -30, lng: -51 }];
  const d = [
    { lat: -30.01, lng: -51 },
    { lat: -30.02, lng: -51 },
  ];

  it("OpenRouteService: corpo da requisição e conversão de segundos", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ distances: [[1.2, 2.5]], durations: [[120, 300]] }), {
          status: 200,
        }),
    );
    const r = await provedorOrs({ apiKey: "chave", fetch }).calcular(o, d);
    expect(r).toEqual({ km: [[1.2, 2.5]], min: [[2, 5]] });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.heigit.org/openrouteservice/v2/matrix/driving-car");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("chave");
    expect(JSON.parse(init.body as string)).toMatchObject({
      locations: [
        [-51, -30],
        [-51, -30.01],
        [-51, -30.02],
      ],
      sources: [0],
      destinations: [1, 2],
      units: "km",
    });
  });

  it("OpenRouteService: 429 vira ErroCota; bloco máximo vem do limite de elementos", async () => {
    const fetch = vi.fn(async () => new Response("limite", { status: 429 }));
    const p = provedorOrs({ apiKey: "x", fetch, maxElementos: 3500 });
    expect(p.blocoMaximo).toBe(59);
    await expect(p.calcular(o, d)).rejects.toBeInstanceOf(ErroCota);
  });

  it("rede instável: tenta de novo após falha de rede e 503; 4xx e 429 não repetem", async () => {
    const esperar = vi.fn(async () => {});
    const ok = () =>
      new Response(JSON.stringify({ distances: [[1, 2]], durations: [[60, 120]] }), {
        status: 200,
      });
    let n = 0;
    const instavel = vi.fn(async () => {
      n++;
      if (n === 1) throw new TypeError("fetch failed");
      if (n === 2) return new Response("fora", { status: 503 });
      return ok();
    });
    const r = await provedorOrs({ apiKey: "x", fetch: instavel, rede: { esperar } }).calcular(o, d);
    expect(r.km).toEqual([[1, 2]]);
    expect(instavel).toHaveBeenCalledTimes(3);
    expect(esperar).toHaveBeenCalledTimes(2);

    const cota = vi.fn(async () => new Response("limite", { status: 429 }));
    await expect(
      provedorOrs({ apiKey: "x", fetch: cota, rede: { esperar } }).calcular(o, d),
    ).rejects.toBeInstanceOf(ErroCota);
    expect(cota).toHaveBeenCalledTimes(1);

    const semRede = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(
      provedorOsrm({ url: "http://x", fetch: semRede, rede: { esperar } }).calcular(o, d),
    ).rejects.toThrow(/falha de rede/);
    expect(semRede).toHaveBeenCalledTimes(3);
  });

  it("rede instável: requisição sem resposta é abortada pelo tempo limite", async () => {
    const travada = vi.fn(
      (_u: string, init?: RequestInit) =>
        new Promise<Response>((_, rej) =>
          init?.signal?.addEventListener("abort", () => rej(init.signal!.reason)),
        ),
    );
    await expect(
      provedorOrs({
        apiKey: "x",
        fetch: travada as unknown as typeof fetch,
        rede: { timeoutMs: 20, tentativas: 2, esperar: async () => {} },
      }).calcular(o, d),
    ).rejects.toThrow(/sem resposta/);
    expect(travada).toHaveBeenCalledTimes(2);
  });

  it("OSRM: URL da tabela e conversão de metros/segundos", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ code: "Ok", distances: [[1000, 2500]], durations: [[60, 150]] }),
        ),
    );
    const r = await provedorOsrm({ url: "http://localhost:5000/", fetch }).calcular(o, d);
    expect(r).toEqual({ km: [[1, 2.5]], min: [[1, 2.5]] });
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe(
      "http://localhost:5000/table/v1/driving/-51.000000,-30.000000;-51.000000,-30.010000;-51.000000,-30.020000?sources=0&destinations=1;2&annotations=duration,distance",
    );
  });
});

describe("motor com ajustes de viagem", () => {
  it("visita dentro de bloqueio fica sem atribuição por acesso bloqueado", () => {
    const ps = [parada("Bloq", 0.05, 0), parada("Livre", 0.02, 0)];
    const viagem = aplicarAjustes(
      (x, y) => ({ km: distTeste(x, y), min: (distTeste(x, y) / 30) * 60 }),
      ajustes({
        bloqueios: [
          {
            id: "b",
            descricao: "Rua interditada",
            ativo: true,
            tipo: "bloqueio",
            area: circulo(0.05, 0, 0.3),
            inicio: "2026-11-26T00:00",
            fim: "2026-11-27T00:00",
          },
        ],
      }),
      dia,
    );
    for (const perfilId of ["otimizado", "prioridade"]) {
      const r = programar({
        paradas: ps,
        equipes: [equipe("A")],
        fixas: {},
        cfg: { ...cfgTeste, perfilId },
        dist: distTeste,
        viagem,
      });
      expect(r.rotas["A"]).toEqual(["Livre"]);
      expect(r.naoAtendidas).toEqual([
        expect.objectContaining({ idEquipamento: "Bloq", motivo: "Acesso bloqueado" }),
      ]);
    }
  });

  it("folga de SLA aumenta o deslocamento até a visita com prazo apertado", () => {
    const ps = [parada("Urgente", 0.01, 0, { prazo: new Date(2026, 10, 26, 10) })];
    const sem = programar({
      paradas: ps,
      equipes: [equipe("A")],
      fixas: {},
      cfg: { ...cfgTeste, perfilId: "otimizado" },
      dist: distTeste,
    });
    const com = programar({
      paradas: ps,
      equipes: [equipe("A")],
      fixas: {},
      cfg: { ...cfgTeste, perfilId: "otimizado" },
      dist: distTeste,
      folgaViagem: folgaPorSla({ horasAntesDoPrazo: 24, folgaMin: 15 }, new Date(2026, 10, 25, 18)),
    });
    expect(com.custos.prioridade - sem.custos.prioridade).toBeCloseTo((15 / 60) * 1, 6); // 15 min a mais × urgência 1 (prioridade 4)
  });
});
