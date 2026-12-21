/**
 * Provedor Open-Meteo (https://open-meteo.com), sem chave.
 *
 * ⚠️ USO COMERCIAL: a API pública gratuita é só para uso NÃO comercial, com limites de
 * ~10.000 chamadas/dia, 5.000/hora e 600/minuto (cada local conta como uma chamada).
 * Antes de cobrar clientes, é preciso contratar o plano comercial (customer-api.open-meteo.com,
 * com `apikey`) ou hospedar uma instância própria (o Open-Meteo é open source). Os dois casos
 * são só configuração: OPEN_METEO_URL e OPEN_METEO_API_KEY. O provedor é trocável pela
 * interface WeatherProvider.
 */
import type { LatLng } from "@/lib/domain/types";
import { CODIGOS_TEMPESTADE, type CondicaoHoraria, type WeatherProvider } from "./tipos";

type Fetch = typeof fetch;

export const URL_OPEN_METEO_PADRAO = "https://api.open-meteo.com";

interface RespostaLocal {
  hourly?: {
    time: string[];
    temperature_2m: (number | null)[];
    precipitation: (number | null)[];
    wind_speed_10m: (number | null)[];
    wind_gusts_10m: (number | null)[];
    weather_code: (number | null)[];
    precipitation_probability?: (number | null)[];
  };
}

export function provedorOpenMeteo(
  opts: {
    fetch?: Fetch;
    urlBase?: string | undefined;
    apiKey?: string | undefined;
    fuso?: string;
    maxLocais?: number;
  } = {},
): WeatherProvider {
  const f = opts.fetch ?? fetch;
  const base = (opts.urlBase ?? URL_OPEN_METEO_PADRAO).replace(/\/+$/, "");
  const fuso = opts.fuso ?? "America/Sao_Paulo";
  return {
    id: "open_meteo",
    nome: "Open-Meteo",
    maxLocais: opts.maxLocais ?? 50,
    async previsaoHoraria(locais: LatLng[], dia: string, diaFim?: string) {
      if (!locais.length) return [];
      const q = new URLSearchParams({
        latitude: locais.map((p) => p.lat.toFixed(4)).join(","),
        longitude: locais.map((p) => p.lng.toFixed(4)).join(","),
        hourly:
          "temperature_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,weather_code",
        wind_speed_unit: "kmh",
        timezone: fuso,
        start_date: dia,
        end_date: diaFim ?? dia,
      });
      if (opts.apiKey) q.set("apikey", opts.apiKey);
      const res = await f(`${base}/v1/forecast?${q.toString()}`);
      if (res.status === 429) throw new Error("Open-Meteo: limite de chamadas atingido (429).");
      if (!res.ok)
        throw new Error(`Open-Meteo respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const json = (await res.json()) as RespostaLocal | RespostaLocal[];
      const lista = Array.isArray(json) ? json : [json];
      return lista.map((r) => converter(r));
    },
  };
}

function converter(r: RespostaLocal): CondicaoHoraria[] {
  const h = r.hourly;
  if (!h) return [];
  return h.time.map((hora, i) => {
    const codigo = h.weather_code[i] ?? 0;
    const prob = h.precipitation_probability?.[i];
    return {
      ...(prob === null || prob === undefined ? {} : { probChuvaPct: prob }),
      hora,
      chuvaMmH: h.precipitation[i] ?? 0,
      ventoKmh: h.wind_speed_10m[i] ?? 0,
      rajadaKmh: h.wind_gusts_10m[i] ?? 0,
      tempestade: CODIGOS_TEMPESTADE.has(codigo),
      tempC: h.temperature_2m[i] ?? 0,
      codigo,
    };
  });
}
