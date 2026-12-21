/**
 * Fontes gratuitas de cidade e bairro (rede; `fetch` injetável nos testes):
 *
 * - Municípios: API de malhas do IBGE (v3), uma chamada por estado, mais a API de localidades
 *   para os nomes. RS = 43 (497 municípios). Guardado em disco pelo servidor: muda raramente.
 * - Bairros: a "Malha de Bairros (Censo 2022)" do IBGE só é publicada como arquivo (shapefile);
 *   convertido para GeoJSON, é lido por `criarLocalizador` + `identificarBairro`. Onde não houver
 *   o arquivo, o bairro vem do OpenStreetMap (Nominatim, reverso), que tem limite de 1 consulta
 *   por segundo — o servidor guarda cada resposta e respeita o limite.
 */
import type { LatLng, Localidade } from "@/lib/domain/types";
import { campo, type ColecaoGeo } from "./localizador";

type Fetch = typeof fetch;

export const URL_IBGE_PADRAO = "https://servicodados.ibge.gov.br";
export const URL_NOMINATIM_PADRAO = "https://nominatim.openstreetmap.org";
/** Identificação genérica do aplicativo (exigida pela política de uso do Nominatim). */
export const AGENTE = "Trilhar/1.0 (roteirizacao de notas de servico)";

/** Malha de municípios de um estado (GeoJSON) com o nome de cada um em `properties.nome`. */
export async function municipiosIbge(
  uf: string,
  opts: { fetch?: Fetch; urlBase?: string | undefined } = {},
): Promise<ColecaoGeo> {
  const f = opts.fetch ?? fetch;
  const base = (opts.urlBase ?? URL_IBGE_PADRAO).replace(/\/+$/, "");
  const [malha, lista] = await Promise.all([
    f(
      `${base}/api/v3/malhas/estados/${encodeURIComponent(uf)}?intrarregiao=municipio&formato=application/vnd.geo%2Bjson&qualidade=intermediaria`,
      { headers: { Accept: "application/vnd.geo+json" } },
    ),
    f(`${base}/api/v1/localidades/estados/${encodeURIComponent(uf)}/municipios`),
  ]);
  if (!malha.ok) throw new Error(`IBGE (malha de municípios) respondeu ${malha.status}`);
  if (!lista.ok) throw new Error(`IBGE (lista de municípios) respondeu ${lista.status}`);
  const geo = (await malha.json()) as ColecaoGeo;
  const nomes = new Map(
    ((await lista.json()) as { id: number | string; nome: string }[]).map((m) => [
      String(m.id),
      m.nome,
    ]),
  );
  return {
    type: "FeatureCollection",
    features: (geo.features ?? []).map((ft) => {
      const codigo = campo(ft.properties ?? {}, ["codarea", "CD_MUN", "id"]);
      return { ...ft, properties: { codigo, nome: nomes.get(codigo) ?? codigo } };
    }),
  };
}

export function identificarMunicipio(props: Record<string, unknown>): Localidade | null {
  const codigo = campo(props, ["codigo", "codarea", "CD_MUN"]);
  const nome = campo(props, ["nome", "NM_MUN"]) || codigo;
  return codigo ? { codigo, nome } : null;
}

interface RespostaNominatim {
  address?: Record<string, string | undefined>;
}

/** Bairro pelo OpenStreetMap (Nominatim reverso). null = sem bairro naquele ponto. */
export async function bairroNominatim(
  p: LatLng,
  opts: { fetch?: Fetch; urlBase?: string | undefined } = {},
): Promise<Localidade | null> {
  const f = opts.fetch ?? fetch;
  const base = (opts.urlBase ?? URL_NOMINATIM_PADRAO).replace(/\/+$/, "");
  const q = new URLSearchParams({
    format: "jsonv2",
    lat: p.lat.toFixed(6),
    lon: p.lng.toFixed(6),
    zoom: "16",
    addressdetails: "1",
  });
  const res = await f(`${base}/reverse?${q.toString()}`, {
    headers: { "User-Agent": AGENTE, "Accept-Language": "pt-BR" },
  });
  if (res.status === 429) throw new Error("OpenStreetMap: limite de consultas atingido (429).");
  if (!res.ok) throw new Error(`OpenStreetMap respondeu ${res.status}`);
  const a = ((await res.json()) as RespostaNominatim).address ?? {};
  const nome = a["suburb"] ?? a["neighbourhood"] ?? a["quarter"] ?? a["city_district"];
  return nome ? { codigo: "", nome } : null;
}
