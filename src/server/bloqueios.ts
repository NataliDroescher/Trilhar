/**
 * Interdições de vias lidas automaticamente de um mapa KML público (somente servidor).
 *
 * BLOQUEIOS_KML_URL: endereço do KML. Padrão: mapa de rodovias com alteração de fluxo do RS
 * (Google My Maps alimentado por DAER, PRF, DNIT, EGR e Brigada Militar). "nenhum" desliga.
 * BLOQUEIOS_CACHE_MIN: minutos até ler o mapa de novo (padrão 15).
 *
 * Sem garantia de manutenção do mapa por parte do governo: se ele sair do ar ou mudar de
 * endereço, o app avisa e continua com os bloqueios cadastrados à mão.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env, num } from "./env";
import type { BloqueioViagem } from "@/lib/travel/ajustes";
import { lerBloqueiosKml, URL_MAPA_BLOQUEIOS_RS } from "@/lib/travel/bloqueiosKml";

const pastaCache = () => path.resolve(process.cwd(), env("TRAVEL_CACHE_DIR") ?? ".cache/viagem");

export interface RespostaBloqueios {
  bloqueios: BloqueioViagem[];
  /** Quando o mapa foi lido (ISO). */
  obtidoEm: string | null;
  fonte: string | null;
  aviso?: string;
}

let memoria: RespostaBloqueios | null = null;

export async function bloqueiosDoMapa(forcar = false): Promise<RespostaBloqueios> {
  const url = env("BLOQUEIOS_KML_URL") ?? URL_MAPA_BLOQUEIOS_RS;
  if (url === "nenhum") return { bloqueios: [], obtidoEm: null, fonte: null };
  const validade = num("BLOQUEIOS_CACHE_MIN", 15) * 60_000;
  const arquivo = path.join(pastaCache(), "bloqueios-mapa.json");
  if (!memoria) {
    try {
      memoria = JSON.parse(await readFile(arquivo, "utf8")) as RespostaBloqueios;
    } catch {
      memoria = null;
    }
  }
  const fresco =
    memoria?.obtidoEm &&
    memoria.fonte === url &&
    Date.now() - Date.parse(memoria.obtidoEm) < validade;
  if (memoria && fresco && !forcar) return memoria;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`o mapa respondeu ${res.status}`);
    const kml = await res.text();
    if (kml.startsWith("PK"))
      throw new Error("o endereço devolveu KMZ (compactado); use o link com forcekml=1");
    memoria = {
      bloqueios: lerBloqueiosKml(kml, { fonte: "mapa" }),
      obtidoEm: new Date().toISOString(),
      fonte: url,
    };
    await mkdir(pastaCache(), { recursive: true });
    await writeFile(arquivo, JSON.stringify(memoria)).catch(() => undefined);
    return memoria;
  } catch (e) {
    const motivo = `Não foi possível ler o mapa de interdições: ${e instanceof Error ? e.message : String(e)}.`;
    if (memoria?.fonte === url)
      return { ...memoria, aviso: `${motivo} Usando a última leitura (${memoria.obtidoEm}).` };
    return { bloqueios: [], obtidoEm: null, fonte: url, aviso: motivo };
  }
}
