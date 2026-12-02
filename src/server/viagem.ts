/**
 * Serviço de matrizes de viagem (somente servidor: lê chaves de API e grava cache em disco).
 *
 * Variáveis de ambiente (veja .env.example):
 *   TRAVEL_PROVIDER, ORS_API_KEY, ORS_MATRIZ_POR_DIA, ORS_MATRIZ_POR_MINUTO,
 *   ORS_MATRIZ_MAX_ELEMENTOS, ORS_MATRIZ_RAIO_KM, OSRM_URL, OSRM_MAX_TABELA,
 *   OSRM_MATRIZ_RAIO_KM, TRAVEL_CACHE_DIR.
 *
 * Cache agressivo: cada par consultado é guardado em <TRAVEL_CACHE_DIR>/pares-<provedor>.json
 * e reaproveitado em todas as roteirizações seguintes (os provedores gratuitos não têm
 * trânsito, então o par não expira por horário). O consumo diário da cota do ORS fica em
 * cota-ors.json para sobreviver a reinícios.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LatLng } from "@/lib/domain/types";
import { env, num } from "./env";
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

// --- gravação em disco: atômica (arquivo temporário + rename) e uma de cada vez por arquivo ---
const filasGravacao = new Map<string, Promise<void>>();

/** Grava JSON sem deixar o arquivo pela metade se duas roteirizações gravarem juntas. */
function gravarJson(nome: string, dados: unknown): Promise<void> {
  const anterior = filasGravacao.get(nome) ?? Promise.resolve();
  const proxima = anterior.then(async () => {
    await mkdir(pastaCache(), { recursive: true });
    const destino = path.join(pastaCache(), nome);
    const temp = `${destino}.${process.pid}.tmp`;
    const texto = JSON.stringify(dados);
    try {
      await writeFile(temp, texto);
      await rename(temp, destino);
    } catch {
      // Windows pode recusar o rename com o arquivo aberto (antivírus/indexador): grava direto.
      await writeFile(destino, texto);
    }
  });
  const segura = proxima.catch(() => undefined);
  filasGravacao.set(nome, segura);
  return proxima;
}

/** Uma matriz por vez por provedor: a segunda chamada aproveita o cache da primeira e não gasta cota. */
const filasMatriz = new Map<string, Promise<unknown>>();
function emFila<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const anterior = filasMatriz.get(id) ?? Promise.resolve();
  const proxima = anterior.then(fn, fn);
  filasMatriz.set(
    id,
    proxima.catch(() => undefined),
  );
  return proxima;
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
      ref.sujo = false;
      await gravarJson(`pares-${id}.json`, ref.dados);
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
  await gravarJson("cota-ors.json", limitadorOrs.estado);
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

export function matrizServidor(id: ProvedorViagemId, pontos: LatLng[]): Promise<RespostaMatriz> {
  return emFila(id, () => calcularMatrizServidor(id, pontos));
}

async function calcularMatrizServidor(
  id: ProvedorViagemId,
  pontos: LatLng[],
): Promise<RespostaMatriz> {
  const provedor = provedorRemoto(id);
  if (!provedor)
    throw new Error(`Provedor ${NOMES_PROVEDOR[id] ?? id} não está configurado no servidor`);
  const { cache, salvar } = await abrirCache(id);
  const limitador = id === "ors" ? await obterLimitadorOrs() : undefined;
  try {
    // Pares além do raio (padrão 150 km no ORS) usam linha reta: nenhuma equipe faz esses
    // trajetos e consultá-los gastaria a cota diária num estado inteiro.
    const raioMaxKm =
      id === "ors"
        ? num("ORS_MATRIZ_RAIO_KM", 150)
        : Number(env("OSRM_MATRIZ_RAIO_KM")) || undefined;
    // Cota esgotada, rede instável ou erro do serviço no meio: devolve o que já tem (cache +
    // blocos que chegaram nesta chamada); o restante cai na linha reta no navegador.
    const r = await calcularMatriz(pontos, provedor, cache, limitador, {
      raioMaxKm,
      parcialNoErro: true,
    });
    const resposta: RespostaMatriz = {
      matriz: r.matriz,
      provedor: id,
      requisicoes: r.requisicoes,
      paresDoCache: r.paresDoCache,
    };
    if (r.erro !== undefined) {
      const n = r.matriz.pontos.length;
      const motivo = r.erro instanceof Error ? r.erro.message : String(r.erro);
      resposta.aviso =
        r.erro instanceof ErroCota
          ? motivo
          : `${motivo} ${r.paresDoCache + r.paresNovos} de ${n * (n - 1)} trechos vieram do cache; o restante usa linha reta.`;
    }
    return resposta;
  } finally {
    await salvar().catch(() => undefined);
    await salvarCota().catch(() => undefined);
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
  await gravarJson(`tracados-${id}.json`, cache).catch(() => undefined);
  if (limitador) await gravarJson("cota-ors-rotas.json", limitador.estado).catch(() => undefined);
  return g;
}
