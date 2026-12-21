/**
 * Cidade e bairro de cada equipamento pela coordenada (somente servidor).
 *
 * Variáveis (veja .env.example):
 * - TERRITORIO_UFS: códigos IBGE dos estados atendidos (padrão "43" = RS; ex.: "43,42").
 * - IBGE_URL: base da API do IBGE (padrão https://servicodados.ibge.gov.br).
 * - BAIRROS_GEOJSON: arquivo GeoJSON com a malha de bairros (ex.: IBGE Censo 2022 convertido).
 * - BAIRROS_FONTE: arquivo | osm | nenhum. Padrão: arquivo se BAIRROS_GEOJSON existir, senão osm.
 * - NOMINATIM_URL: base do Nominatim (OpenStreetMap). Limite público: 1 consulta/segundo.
 * - TERRITORIO_CACHE_DIR: pasta do cache (padrão .cache/territorio).
 *
 * Municípios: baixados uma vez por estado e guardados em disco. Bairros pelo OpenStreetMap:
 * cada ponto consultado fica guardado (por coordenada com 4 casas ≈ 11 m), então só pontos
 * novos geram consulta. Para não prender a tela, cada chamada consulta no máximo
 * BAIRROS_OSM_POR_CHAMADA pontos novos (padrão 120); o resto vem na próxima.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LatLng, Localidade } from "@/lib/domain/types";
import { env, num } from "./env";
import { bairroNominatim, identificarMunicipio, municipiosIbge } from "@/lib/territorio/fontes";
import {
  criarLocalizador,
  identificarBairro,
  type ColecaoGeo,
  type Localizador,
} from "@/lib/territorio/localizador";

const pasta = () => path.resolve(process.cwd(), env("TERRITORIO_CACHE_DIR") ?? ".cache/territorio");

async function lerJson<T>(arquivo: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(arquivo, "utf8")) as T;
  } catch {
    return null;
  }
}
async function gravarJson(nome: string, dados: unknown) {
  await mkdir(pasta(), { recursive: true });
  await writeFile(path.join(pasta(), nome), JSON.stringify(dados));
}

let municipios: Localizador | null = null;
async function localizadorMunicipios(): Promise<Localizador> {
  if (municipios) return municipios;
  const ufs = (env("TERRITORIO_UFS") ?? "43")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const features: ColecaoGeo["features"] = [];
  for (const uf of ufs) {
    const nome = `municipios-${uf}.json`;
    let geo = await lerJson<ColecaoGeo>(path.join(pasta(), nome));
    if (!geo?.features?.length) {
      geo = await municipiosIbge(uf, { urlBase: env("IBGE_URL") });
      await gravarJson(nome, geo);
    }
    features.push(...geo.features);
  }
  municipios = criarLocalizador({ features }, identificarMunicipio);
  return municipios;
}

let bairrosArquivo: Localizador | null | undefined;
async function localizadorBairrosArquivo(): Promise<Localizador | null> {
  if (bairrosArquivo !== undefined) return bairrosArquivo;
  const arq = env("BAIRROS_GEOJSON");
  const geo = arq ? await lerJson<ColecaoGeo>(path.resolve(process.cwd(), arq)) : null;
  bairrosArquivo = geo ? criarLocalizador(geo, identificarBairro) : null;
  return bairrosArquivo;
}

type CacheOsm = Record<string, Localidade | null>;
let cacheOsm: CacheOsm | null = null;
let ultimaConsultaOsm = 0;
const chaveOsm = (p: LatLng) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

export interface PontoLocalizado {
  id: string;
  cidade: Localidade | null;
  bairro: Localidade | null;
  /** O bairro ainda não foi consultado (limite do OpenStreetMap): pedir de novo. */
  bairroPendente?: boolean;
}

export interface RespostaLocalizacao {
  pontos: PontoLocalizado[];
  /** Pontos que ainda não têm bairro consultado (pedir de novo depois). */
  pendentes: number;
  aviso?: string;
}

export async function localizarPontos(
  pontos: (LatLng & { id: string })[],
): Promise<RespostaLocalizacao> {
  const avisos: string[] = [];
  let mun: Localizador | null = null;
  try {
    mun = await localizadorMunicipios();
  } catch (e) {
    avisos.push(`Municípios indisponíveis: ${e instanceof Error ? e.message : String(e)}`);
  }
  const arquivo = await localizadorBairrosArquivo();
  const fonte = env("BAIRROS_FONTE") ?? (arquivo ? "arquivo" : "osm");
  if (fonte === "osm" && !cacheOsm)
    cacheOsm = (await lerJson<CacheOsm>(path.join(pasta(), "bairros-osm.json"))) ?? {};

  const limite = num("BAIRROS_OSM_POR_CHAMADA", 120);
  let consultas = 0;
  let pendentes = 0;
  let falhaOsm: string | null = null;
  const r: PontoLocalizado[] = [];
  for (const p of pontos) {
    const cidade = mun?.localizar(p) ?? null;
    let bairro: Localidade | null = null;
    let bairroPendente = false;
    if (fonte === "arquivo" && arquivo) bairro = arquivo.localizar(p);
    else if (fonte === "osm" && cidade && cacheOsm) {
      const k = chaveOsm(p);
      if (k in cacheOsm) bairro = cacheOsm[k] ?? null;
      else if (falhaOsm || consultas >= limite) {
        pendentes++;
        bairroPendente = true;
      } else {
        const espera = ultimaConsultaOsm + 1100 - Date.now();
        if (espera > 0) await new Promise((ok) => setTimeout(ok, espera));
        ultimaConsultaOsm = Date.now();
        consultas++;
        try {
          bairro = await bairroNominatim(p, { urlBase: env("NOMINATIM_URL") });
          cacheOsm[k] = bairro;
        } catch (e) {
          falhaOsm = e instanceof Error ? e.message : String(e);
          pendentes++;
          bairroPendente = true;
        }
      }
    }
    r.push({ id: p.id, cidade, bairro, ...(bairroPendente ? { bairroPendente } : {}) });
  }
  if (consultas && cacheOsm) await gravarJson("bairros-osm.json", cacheOsm).catch(() => undefined);
  if (falhaOsm) avisos.push(`Bairros (OpenStreetMap): ${falhaOsm}`);
  // Com falha do OpenStreetMap não adianta pedir de novo já: o cliente só avisa.
  if (falhaOsm) pendentes = 0;
  if (pendentes)
    avisos.push(`${pendentes} ponto(s) ainda sem bairro consultado; continua em seguida.`);
  return { pontos: r, pendentes, ...(avisos.length ? { aviso: avisos.join(" ") } : {}) };
}
