/**
 * Implementações de TravelTimeProvider. Recebem `fetch` por injeção (testes usam um falso).
 *
 * OpenRouteService — plano gratuito (Standard), endpoint /v2/matrix em api.heigit.org/openrouteservice
 *   (o domínio antigo api.openrouteservice.org foi desligado em 28/09/2026 e responde 410):
 *   - até 3.500 pares origem × destino por requisição (ex.: 59 × 59);
 *   - cota padrão de 500 matrizes/dia e 40/minuto (confira no painel da conta: account.heigit.org);
 *   - a chave fica só no servidor (ORS_API_KEY).
 *
 * OSRM — autohospedado via Docker (docker/osrm). Sem cota; o limite é `--max-table-size`
 * do servidor (padrão 100 coordenadas por requisição). Não use o servidor público de
 * demonstração (router.project-osrm.org) em produção.
 */
import type { LatLng } from "@/lib/domain/types";
import { haversineKm } from "@/lib/routing/distance";
import type { AnelLngLat, TravelTimeProvider } from "./tipos";

type Fetch = typeof fetch;

export class ErroCota extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroCota";
  }
}

export class ErroProvedor extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroProvedor";
  }
}

export interface OpcoesRede {
  /** Tempo máximo de cada tentativa (ms). */
  timeoutMs?: number;
  /** Total de tentativas para falhas de rede, tempo esgotado e 502/503/504. */
  tentativas?: number;
  /** Espera entre tentativas (injetável nos testes). */
  esperar?: (ms: number) => Promise<void>;
}

const TRANSITORIOS = new Set([502, 503, 504]);

/**
 * fetch com tempo limite e novas tentativas. Rede oscilando (troca de Wi-Fi, VPN,
 * ERR_NETWORK_CHANGED) não deve derrubar a roteirização nem deixá-la presa esperando
 * uma resposta que nunca chega. Erros definitivos (4xx, 429) voltam na primeira resposta.
 */
export function comTentativas(f: Fetch, nome: string, opts: OpcoesRede = {}): Fetch {
  const timeoutMs = opts.timeoutMs ?? 45_000;
  const tentativas = Math.max(1, opts.tentativas ?? 3);
  const esperar = opts.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return (async (url: string, init?: RequestInit) => {
    let ultimo: unknown;
    for (let t = 1; t <= tentativas; t++) {
      try {
        const res = await f(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
        if (!TRANSITORIOS.has(res.status) || t === tentativas) return res;
        ultimo = new Error(`respondeu ${res.status}`);
      } catch (e) {
        ultimo = e;
      }
      await esperar(1000 * t * t);
    }
    const tempo = (ultimo as { name?: string } | null)?.name === "TimeoutError";
    throw new ErroProvedor(
      tempo
        ? `${nome}: sem resposta em ${Math.round(timeoutMs / 1000)} s (rede lenta ou serviço fora do ar).`
        : `${nome}: falha de rede (${ultimo instanceof Error ? ultimo.message : String(ultimo)}). Verifique a conexão.`,
    );
  }) as Fetch;
}

export function provedorLinhaRetaMatriz(
  fatorCorrecao: number,
  velocidadeKmh: number,
): TravelTimeProvider {
  const fator = fatorCorrecao > 0 ? fatorCorrecao : 1;
  const vel = velocidadeKmh > 0 ? velocidadeKmh : 30;
  return {
    id: "linha_reta",
    nome: "Linha reta × fator",
    blocoMaximo: Number.MAX_SAFE_INTEGER,
    async calcular(origens, destinos) {
      const km = origens.map((o) => destinos.map((d) => haversineKm(o, d) * fator));
      return { km, min: km.map((l) => l.map((k) => (k / vel) * 60)) };
    },
  };
}

export const URL_ORS_PADRAO = "https://api.heigit.org/openrouteservice";

export function provedorOrs(opts: {
  apiKey: string;
  fetch?: Fetch;
  maxElementos?: number;
  maxPontosRota?: number;
  perfil?: string;
  /** Base da API. api.openrouteservice.org foi desligado em 28/09/2026; o atual é api.heigit.org. */
  urlBase?: string | undefined;
  rede?: OpcoesRede;
}): TravelTimeProvider {
  const f = comTentativas(opts.fetch ?? fetch, "OpenRouteService", opts.rede);
  const perfil = opts.perfil ?? "driving-car";
  const base = (opts.urlBase ?? URL_ORS_PADRAO).replace(/\/+$/, "");
  /**
   * Directions (geojson). Com `evitar`, usa options.avoid_polygons: a rota contorna de verdade
   * as áreas bloqueadas. Limite do ORS: cada área a evitar precisa ser pequena (poucos km²).
   */
  async function direcoes(pontos: LatLng[], evitar?: AnelLngLat[]) {
    const corpo: Record<string, unknown> = {
      coordinates: pontos.map((p) => [p.lng, p.lat]),
      instructions: false,
      // -1 = sem limite para "encaixar" o ponto na rua mais próxima. O padrão do ORS é 350 m,
      // e bases/equipamentos fora da malha viária (ilhas, áreas rurais) fariam a rota falhar.
      radiuses: pontos.map(() => -1),
    };
    if (evitar?.length)
      corpo["options"] = {
        avoid_polygons: { type: "MultiPolygon", coordinates: evitar.map((anel) => [anel]) },
      };
    const res = await f(`${base}/v2/directions/${perfil}/geojson`, {
      method: "POST",
      headers: {
        Authorization: opts.apiKey,
        "Content-Type": "application/json",
        Accept: "application/geo+json",
      },
      body: JSON.stringify(corpo),
    });
    if (res.status === 429) throw new ErroCota("OpenRouteService: cota de rotas excedida (429).");
    if (!res.ok)
      throw new ErroProvedor(
        `OpenRouteService (rota) respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`,
      );
    const json = (await res.json()) as {
      features?: {
        geometry?: { coordinates?: [number, number][] };
        properties?: { summary?: { distance?: number; duration?: number } };
      }[];
    };
    const ft = json.features?.[0];
    const coords = ft?.geometry?.coordinates;
    if (!coords?.length) throw new ErroProvedor("OpenRouteService: rota sem geometria");
    return {
      coords: coords.map(([lng, lat]) => ({ lat, lng })),
      km: (ft?.properties?.summary?.distance ?? 0) / 1000,
      min: (ft?.properties?.summary?.duration ?? 0) / 60,
    };
  }
  return {
    id: "ors",
    nome: "OpenRouteService",
    blocoMaximo: Math.floor(Math.sqrt(opts.maxElementos ?? 3500)),
    // Directions do plano gratuito: até 50 pontos por requisição.
    maxPontosRota: opts.maxPontosRota ?? 50,
    async tracado(pontos, evitar) {
      return (await direcoes(pontos, evitar)).coords;
    },
    async desvio(a, b, evitar) {
      const r = await direcoes([a, b], evitar);
      return { km: r.km, min: r.min };
    },
    async calcular(origens, destinos) {
      const locations = [...origens, ...destinos].map((p) => [p.lng, p.lat]);
      const res = await f(`${base}/v2/matrix/${perfil}`, {
        method: "POST",
        headers: {
          Authorization: opts.apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          locations,
          sources: origens.map((_, i) => i),
          destinations: destinos.map((_, i) => origens.length + i),
          metrics: ["distance", "duration"],
          units: "km",
        }),
      });
      if (res.status === 429)
        throw new ErroCota("OpenRouteService: cota excedida (429). Tente mais tarde.");
      if (res.status === 410)
        throw new ErroProvedor(
          "OpenRouteService: endereço desativado (410). Ajuste ORS_URL_BASE no .env.",
        );
      if (res.status === 401 || res.status === 403)
        throw new ErroProvedor("OpenRouteService: chave inválida ou sem permissão (ORS_API_KEY).");
      if (!res.ok)
        throw new ErroProvedor(
          `OpenRouteService respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`,
        );
      const json = (await res.json()) as {
        distances?: (number | null)[][];
        durations?: (number | null)[][];
      };
      if (!json.distances || !json.durations)
        throw new ErroProvedor("OpenRouteService: resposta sem distances/durations");
      return {
        km: json.distances,
        min: json.durations.map((l) => l.map((s) => (s === null ? null : s / 60))),
      };
    },
  };
}

export function provedorOsrm(opts: {
  url: string;
  fetch?: Fetch;
  maxTabela?: number;
  perfil?: string;
  rede?: OpcoesRede;
}): TravelTimeProvider {
  const f = comTentativas(opts.fetch ?? fetch, "OSRM", opts.rede);
  const base = opts.url.replace(/\/+$/, "");
  const perfil = opts.perfil ?? "driving";
  return {
    id: "osrm",
    nome: "OSRM",
    blocoMaximo: Math.floor((opts.maxTabela ?? 100) / 2),
    maxPontosRota: 100,
    async tracado(pontos) {
      const coords = pontos.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";");
      const res = await f(`${base}/route/v1/${perfil}/${coords}?overview=full&geometries=geojson`);
      if (!res.ok)
        throw new ErroProvedor(
          `OSRM (rota) respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`,
        );
      const json = (await res.json()) as {
        code: string;
        routes?: { geometry?: { coordinates?: [number, number][] } }[];
      };
      const c = json.routes?.[0]?.geometry?.coordinates;
      if (json.code !== "Ok" || !c?.length)
        throw new ErroProvedor(`OSRM: rota sem geometria (${json.code})`);
      return c.map(([lng, lat]) => ({ lat, lng }));
    },
    async calcular(origens, destinos) {
      const coords = [...origens, ...destinos]
        .map((p: LatLng) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`)
        .join(";");
      const sources = origens.map((_, i) => i).join(";");
      const destinations = destinos.map((_, i) => origens.length + i).join(";");
      const url = `${base}/table/v1/${perfil}/${coords}?sources=${sources}&destinations=${destinations}&annotations=duration,distance`;
      const res = await f(url);
      if (!res.ok)
        throw new ErroProvedor(`OSRM respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const json = (await res.json()) as {
        code: string;
        message?: string;
        distances?: (number | null)[][];
        durations?: (number | null)[][];
      };
      if (json.code !== "Ok" || !json.distances || !json.durations)
        throw new ErroProvedor(`OSRM: ${json.message ?? json.code}`);
      return {
        km: json.distances.map((l) => l.map((m) => (m === null ? null : m / 1000))),
        min: json.durations.map((l) => l.map((s) => (s === null ? null : s / 60))),
      };
    },
  };
}
