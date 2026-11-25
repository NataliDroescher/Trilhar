/**
 * Serviço de matrizes de viagem (somente servidor: lê chaves de API e grava cache em disco).
 *
 * Variáveis de ambiente (veja .env.example):
 *   TRAVEL_PROVIDER, ORS_API_KEY, ORS_MATRIZ_POR_DIA, ORS_MATRIZ_POR_MINUTO,
 *   ORS_MATRIZ_MAX_ELEMENTOS, OSRM_URL, OSRM_MAX_TABELA, TRAVEL_CACHE_DIR.
 *
 * Cache agressivo: cada par consultado é guardado em <TRAVEL_CACHE_DIR>/pares-<provedor>.json
 * e reaproveitado em todas as roteirizações seguintes (os provedores gratuitos não têm
 * trânsito, então o par não expira por horário). O consumo diário da cota do ORS fica em
 * cota-ors.json para sobreviver a reinícios.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import type { LatLng } from "@/lib/domain/types";
import { osrmResponde } from "./osrmSetup";
import { LimitadorCota, type EstadoCota } from "@/lib/travel/limitador";
import { calcularMatriz, type CachePares } from "@/lib/travel/matriz";
import { chaveTracado, tracarRota } from "@/lib/travel/tracado";
import { ErroCota, provedorOrs, provedorOsrm } from "@/lib/travel/provedores";
import {
  NOMES_PROVEDOR,
  type MatrizViagem,
  type ProvedorViagemId,
  type TravelTimeProvider,
} from "@/lib/travel/tipos";

// Execução local: lê o .env do projeto (o Vite só expõe as variáveis VITE_* ao navegador) e o
// relê quando o arquivo muda — assim uma chave gravada depois que o app subiu já vale.
// Variáveis definidas no ambiente do sistema antes de o app subir têm precedência.
const doSistema = new Set(Object.keys(process.env));
let mtimeEnv = -1;
function carregarEnvLocal() {
  const arquivo = path.resolve(process.cwd(), ".env");
  let mtime = 0;
  try {
    mtime = statSync(arquivo).mtimeMs;
  } catch {
    return; // sem .env: usa só o ambiente
  }
  if (mtime === mtimeEnv) return;
  mtimeEnv = mtime;
  try {
    const valores = parseEnv(readFileSync(arquivo, "utf8"));
    for (const [k, v] of Object.entries(valores)) if (!doSistema.has(k)) process.env[k] = v;
  } catch {
    /* .env ilegível: mantém o que já havia */
  }
}

const env = (k: string) => {
  carregarEnvLocal();
  return process.env[k]?.trim() || undefined;
};
const num = (k: string, padrao: number) => {
  const n = Number(env(k));
  return Number.isFinite(n) && n > 0 ? n : padrao;
};

const pastaCache = () => path.resolve(process.cwd(), env("TRAVEL_CACHE_DIR") ?? ".cache/viagem");

export interface InfoProvedor {
  id: ProvedorViagemId;
  nome: string;
  configurado: boolean;
  detalhe: string;
}

export interface InfoViagem {
  padrao: ProvedorViagemId;
  provedores: InfoProvedor[];
  cotaOrsRestante: number | null;
}

function provedorRemoto(id: ProvedorViagemId): TravelTimeProvider | null {
  if (id === "ors") {
    const apiKey = env("ORS_API_KEY");
    return apiKey
      ? provedorOrs({
          apiKey,
          maxElementos: num("ORS_MATRIZ_MAX_ELEMENTOS", 3500),
          urlBase: env("ORS_URL_BASE"),
        })
      : null;
  }
  if (id === "osrm") {
    const url = env("OSRM_URL");
    return url ? provedorOsrm({ url, maxTabela: num("OSRM_MAX_TABELA", 100) }) : null;
  }
  return null;
}

// --- cache em disco (um arquivo por provedor, carregado sob demanda) ---
const caches = new Map<
  string,
  { dados: Record<string, [number | null, number | null]>; sujo: boolean }
>();

async function abrirCache(id: string) {
  let c = caches.get(id);
  if (!c) {
    let dados: Record<string, [number | null, number | null]> = {};
    try {
      dados = JSON.parse(await readFile(path.join(pastaCache(), `pares-${id}.json`), "utf8"));
    } catch {
      /* primeiro uso */
    }
    c = { dados, sujo: false };
    caches.set(id, c);
  }
  const ref = c;
  const cache: CachePares = {
    get: (k) => ref.dados[k],
    set: (k, v) => {
      ref.dados[k] = v;
      ref.sujo = true;
    },
  };
  return {
    cache,
    salvar: async () => {
      if (!ref.sujo) return;
      await mkdir(pastaCache(), { recursive: true });
      await writeFile(path.join(pastaCache(), `pares-${id}.json`), JSON.stringify(ref.dados));
      ref.sujo = false;
    },
  };
}

// --- cota do ORS ---
let limitadorOrs: LimitadorCota | null = null;

async function obterLimitadorOrs(): Promise<LimitadorCota> {
  if (!limitadorOrs) {
    let estado: EstadoCota = { dia: "", usadas: 0 };
    try {
      estado = JSON.parse(await readFile(path.join(pastaCache(), "cota-ors.json"), "utf8"));
    } catch {
      /* primeiro uso */
    }
    limitadorOrs = new LimitadorCota(
      num("ORS_MATRIZ_POR_MINUTO", 40),
      num("ORS_MATRIZ_POR_DIA", 500),
      estado,
    );
  }
  return limitadorOrs;
}

async function salvarCota() {
  if (!limitadorOrs) return;
  await mkdir(pastaCache(), { recursive: true });
  await writeFile(path.join(pastaCache(), "cota-ors.json"), JSON.stringify(limitadorOrs.estado));
}

export async function infoViagem(): Promise<InfoViagem> {
  const ors = !!env("ORS_API_KEY");
  const urlOsrm = env("OSRM_URL");
  const osrm = !!urlOsrm && (await osrmResponde(urlOsrm));
  const pedido = (env("TRAVEL_PROVIDER") ?? "linha_reta") as ProvedorViagemId;
  const padrao: ProvedorViagemId =
    (pedido === "ors" && ors) || (pedido === "osrm" && osrm) ? pedido : "linha_reta";
  return {
    padrao,
    provedores: [
      {
        id: "linha_reta",
        nome: NOMES_PROVEDOR.linha_reta,
        configurado: true,
        detalhe: "Haversine × fator, velocidade média constante",
      },
      {
        id: "ors",
        nome: NOMES_PROVEDOR.ors,
        configurado: ors,
        detalhe: ors ? "Chave configurada" : "Defina ORS_API_KEY no .env",
      },
      {
        id: "osrm",
        nome: NOMES_PROVEDOR.osrm,
        configurado: osrm,
        detalhe: osrm
          ? `Respondendo em ${urlOsrm}`
          : urlOsrm
            ? `Não responde em ${urlOsrm}. O container está rodando? (docker compose up -d)`
            : "Não configurado: defina OSRM_URL no .env",
      },
    ],
    cotaOrsRestante: ors ? (await obterLimitadorOrs()).restantesHoje() : null,
  };
}

export interface RespostaMatriz {
  matriz: MatrizViagem;
  provedor: ProvedorViagemId;
  requisicoes: number;
  paresDoCache: number;
  aviso?: string;
}

export async function matrizServidor(
  id: ProvedorViagemId,
  pontos: LatLng[],
): Promise<RespostaMatriz> {
  const provedor = provedorRemoto(id);
  if (!provedor)
    throw new Error(`Provedor ${NOMES_PROVEDOR[id] ?? id} não está configurado no servidor`);
  const { cache, salvar } = await abrirCache(id);
  const limitador = id === "ors" ? await obterLimitadorOrs() : undefined;
  try {
    const r = await calcularMatriz(pontos, provedor, cache, limitador);
    return {
      matriz: r.matriz,
      provedor: id,
      requisicoes: r.requisicoes,
      paresDoCache: r.paresDoCache,
    };
  } catch (e) {
    if (e instanceof ErroCota) {
      // Devolve o que estiver no cache; o restante cai na linha reta no navegador.
      const parcial = await calcularMatriz(
        pontos,
        {
          ...provedor,
          calcular: async (o, d) => ({
            km: o.map(() => d.map(() => null)),
            min: o.map(() => d.map(() => null)),
          }),
        },
        { get: cache.get, set: () => {} },
      );
      return {
        matriz: parcial.matriz,
        provedor: id,
        requisicoes: 0,
        paresDoCache: parcial.paresDoCache,
        aviso: e.message,
      };
    }
    throw e;
  } finally {
    await salvar();
    await salvarCota();
  }
}

// --- traçado das rotas (desenho pelas ruas no mapa) ---
const tracados = new Map<string, Record<string, string>>();
let limitadorRotasOrs: LimitadorCota | null = null;

async function cacheTracados(id: string) {
  let c = tracados.get(id);
  if (!c) {
    try {
      c = JSON.parse(
        await readFile(path.join(pastaCache(), `tracados-${id}.json`), "utf8"),
      ) as Record<string, string>;
    } catch {
      c = {};
    }
    tracados.set(id, c);
  }
  return c;
}

async function obterLimitadorRotasOrs(): Promise<LimitadorCota> {
  if (!limitadorRotasOrs) {
    let estado: EstadoCota = { dia: "", usadas: 0 };
    try {
      estado = JSON.parse(await readFile(path.join(pastaCache(), "cota-ors-rotas.json"), "utf8"));
    } catch {
      /* primeiro uso */
    }
    limitadorRotasOrs = new LimitadorCota(
      num("ORS_ROTA_POR_MINUTO", 40),
      num("ORS_ROTA_POR_DIA", 2000),
      estado,
    );
  }
  return limitadorRotasOrs;
}

const codificar = (pts: LatLng[]) =>
  pts.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(";");
const decodificar = (s: string): LatLng[] =>
  s.split(";").map((x) => {
    const [lat, lng] = x.split(",").map(Number);
    return { lat: lat!, lng: lng! };
  });

/** Traçado pelas ruas de uma sequência de pontos (com cache em disco por sequência). */
export async function tracadoServidor(id: ProvedorViagemId, pontos: LatLng[]): Promise<LatLng[]> {
  const provedor = provedorRemoto(id);
  if (!provedor?.tracado)
    throw new Error(`Provedor ${NOMES_PROVEDOR[id] ?? id} não está configurado no servidor`);
  const cache = await cacheTracados(id);
  const chave = chaveTracado(id, pontos);
  const salvo = cache[chave];
  if (salvo) return decodificar(salvo);
  const limitador = id === "ors" ? await obterLimitadorRotasOrs() : undefined;
  const g = await tracarRota(provedor, pontos, limitador ? () => limitador.consumir() : undefined);
  cache[chave] = codificar(g);
  await mkdir(pastaCache(), { recursive: true });
  await writeFile(path.join(pastaCache(), `tracados-${id}.json`), JSON.stringify(cache));
  if (limitador)
    await writeFile(
      path.join(pastaCache(), "cota-ors-rotas.json"),
      JSON.stringify(limitador.estado),
    );
  return g;
}
