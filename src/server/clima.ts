/**
 * Serviço de clima (somente servidor).
 *
 * Variáveis (veja .env.example): WEATHER_PROVIDER (open_meteo | nenhum), OPEN_METEO_URL,
 * OPEN_METEO_API_KEY (plano comercial), OPEN_METEO_POR_DIA, OPEN_METEO_POR_MINUTO,
 * WEATHER_CELULA_GRAUS, WEATHER_CACHE_HORAS, DADOS_DIR.
 *
 * ⚠️ O Open-Meteo público é gratuito só para uso NÃO comercial (~10.000 chamadas/dia, cada local
 * conta como uma chamada). Resolver antes de cobrar clientes: plano comercial ou instância própria.
 *
 * Cache: previsões por célula (área de ~11 km) e dia em .cache/clima/previsoes.json. Dias passados
 * não expiram; dias futuros são renovados após WEATHER_CACHE_HORAS (padrão 3 h), porque a previsão
 * é atualizada ao longo do dia.
 * Evidências: clima no momento da execução de cada nota, em <DADOS_DIR>/evidencias-clima.json.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LatLng } from "@/lib/domain/types";
import { env, num } from "./env";
import { LimitadorCota, type EstadoCota } from "@/lib/travel/limitador";
import { provedorOpenMeteo } from "@/lib/weather/openMeteo";
import { celulasDosLocais, piorCaso } from "@/lib/weather/previsao";
import {
  CELULA_PADRAO,
  celula,
  type CondicaoHoraria,
  type EvidenciaClima,
  type PrevisaoDoDia,
  type WeatherProvider,
} from "@/lib/weather/tipos";

const pastaCache = () => path.resolve(process.cwd(), env("CLIMA_CACHE_DIR") ?? ".cache/clima");
const pastaDados = () => path.resolve(process.cwd(), env("DADOS_DIR") ?? "dados");

export function provedorClima(): WeatherProvider | null {
  const id = env("WEATHER_PROVIDER") ?? "open_meteo";
  if (id === "nenhum") return null;
  return provedorOpenMeteo({ urlBase: env("OPEN_METEO_URL"), apiKey: env("OPEN_METEO_API_KEY") });
}

const hojeLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// --- cache de previsões ---
type Entrada = { obtidaEm: string; horas: CondicaoHoraria[] };
let cache: Record<string, Entrada> | null = null;
async function abrirCache() {
  if (!cache) {
    try {
      cache = JSON.parse(
        await readFile(path.join(pastaCache(), "previsoes.json"), "utf8"),
      ) as Record<string, Entrada>;
    } catch {
      cache = {};
    }
  }
  return cache;
}
async function salvarCache() {
  if (!cache) return;
  await mkdir(pastaCache(), { recursive: true });
  await writeFile(path.join(pastaCache(), "previsoes.json"), JSON.stringify(cache));
}

// --- cota ---
let limitador: LimitadorCota | null = null;
async function obterLimitador() {
  if (!limitador) {
    let estado: EstadoCota = { dia: "", usadas: 0 };
    try {
      estado = JSON.parse(await readFile(path.join(pastaCache(), "cota-clima.json"), "utf8"));
    } catch {
      /* primeiro uso */
    }
    limitador = new LimitadorCota(
      num("OPEN_METEO_POR_MINUTO", 600),
      num("OPEN_METEO_POR_DIA", 10000),
      estado,
    );
  }
  return limitador;
}

export interface InfoClima {
  provedor: string | null;
  nome: string | null;
  comercial: boolean;
  cotaRestante: number | null;
}

export async function infoClima(): Promise<InfoClima> {
  const p = provedorClima();
  return {
    provedor: p?.id ?? null,
    nome: p?.nome ?? null,
    comercial: !!env("OPEN_METEO_API_KEY"),
    cotaRestante: p ? (await obterLimitador()).restantesHoje() : null,
  };
}

const expirada = (e: Entrada, dia: string) =>
  dia >= hojeLocal() &&
  Date.now() - Date.parse(e.obtidaEm) > num("WEATHER_CACHE_HORAS", 3) * 3_600_000;

/** Previsão hora a hora do dia para as células que cobrem os locais (com cache e cota). */
export async function previsaoServidor(locais: LatLng[], dia: string): Promise<PrevisaoDoDia> {
  const provedor = provedorClima();
  const passo = num("WEATHER_CELULA_GRAUS", CELULA_PADRAO);
  const resultado: PrevisaoDoDia = {
    dia,
    provedor: provedor?.id ?? "nenhum",
    passo,
    celulas: {},
    obtidaEm: new Date().toISOString(),
  };
  if (!provedor)
    return {
      ...resultado,
      aviso: "Nenhum provedor de clima configurado (WEATHER_PROVIDER=nenhum).",
    };
  const c = await abrirCache();
  const celulas = celulasDosLocais(locais, passo);
  const faltam = celulas.filter((x) => {
    const e = c[`${provedor.id}|${x.chave}|${dia}`];
    return !e || expirada(e, dia);
  });
  try {
    const lim = await obterLimitador();
    for (let i = 0; i < faltam.length; i += provedor.maxLocais) {
      const bloco = faltam.slice(i, i + provedor.maxLocais);
      // cada local conta como uma chamada na cota do Open-Meteo
      for (let k = 0; k < bloco.length; k++) await lim.consumir();
      const previsoes = await provedor.previsaoHoraria(
        bloco.map((x) => x.centro),
        dia,
      );
      bloco.forEach((x, k) => {
        c[`${provedor.id}|${x.chave}|${dia}`] = {
          obtidaEm: new Date().toISOString(),
          horas: previsoes[k] ?? [],
        };
      });
    }
  } catch (e) {
    resultado.aviso = `Previsão incompleta: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    await salvarCache();
    if (limitador) {
      await mkdir(pastaCache(), { recursive: true });
      await writeFile(path.join(pastaCache(), "cota-clima.json"), JSON.stringify(limitador.estado));
    }
  }
  for (const x of celulas) {
    const e = c[`${provedor.id}|${x.chave}|${dia}`];
    if (e?.horas.length) resultado.celulas[x.chave] = e.horas;
  }
  return resultado;
}

/** Dias de `inicio` a `fim` (inclusive), "AAAA-MM-DD". */
function diasEntre(inicio: string, fim: string): string[] {
  const r: string[] = [];
  const d = new Date(`${inicio}T12:00:00Z`);
  const f = new Date(`${fim}T12:00:00Z`);
  while (d <= f && r.length < 16) {
    r.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return r;
}

/**
 * Previsão de vários dias (para remarcar notas barradas pelo clima no próximo dia bom).
 * Uma chamada ao provedor por bloco de locais cobre o período inteiro; o resultado é guardado
 * por dia no mesmo cache da previsão diária.
 */
export async function previsaoPeriodoServidor(
  locais: LatLng[],
  inicio: string,
  fim: string,
): Promise<PrevisaoDoDia[]> {
  const provedor = provedorClima();
  const passo = num("WEATHER_CELULA_GRAUS", CELULA_PADRAO);
  const dias = diasEntre(inicio, fim);
  const base = (dia: string): PrevisaoDoDia => ({
    dia,
    provedor: provedor?.id ?? "nenhum",
    passo,
    celulas: {},
    obtidaEm: new Date().toISOString(),
  });
  if (!provedor || !dias.length) return dias.map(base);
  const c = await abrirCache();
  const celulas = celulasDosLocais(locais, passo);
  const faltam = celulas.filter((x) =>
    dias.some((dia) => {
      const e = c[`${provedor.id}|${x.chave}|${dia}`];
      return !e || expirada(e, dia);
    }),
  );
  let aviso: string | undefined;
  try {
    const lim = await obterLimitador();
    for (let i = 0; i < faltam.length; i += provedor.maxLocais) {
      const bloco = faltam.slice(i, i + provedor.maxLocais);
      for (let k = 0; k < bloco.length; k++) await lim.consumir();
      const previsoes = await provedor.previsaoHoraria(
        bloco.map((x) => x.centro),
        dias[0]!,
        dias[dias.length - 1]!,
      );
      bloco.forEach((x, k) => {
        const horas = previsoes[k] ?? [];
        for (const dia of dias)
          c[`${provedor.id}|${x.chave}|${dia}`] = {
            obtidaEm: new Date().toISOString(),
            horas: horas.filter((h) => h.hora.startsWith(dia)),
          };
      });
    }
  } catch (e) {
    aviso = `Previsão incompleta: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    await salvarCache();
    if (limitador) {
      await mkdir(pastaCache(), { recursive: true });
      await writeFile(path.join(pastaCache(), "cota-clima.json"), JSON.stringify(limitador.estado));
    }
  }
  return dias.map((dia) => {
    const r = base(dia);
    if (aviso) r.aviso = aviso;
    for (const x of celulas) {
      const e = c[`${provedor.id}|${x.chave}|${dia}`];
      if (e?.horas.length) r.celulas[x.chave] = e.horas;
    }
    return r;
  });
}

// --- evidências de clima na execução ---
const arquivoEvidencias = () => path.join(pastaDados(), "evidencias-clima.json");

export async function listarEvidencias(): Promise<EvidenciaClima[]> {
  try {
    return JSON.parse(await readFile(arquivoEvidencias(), "utf8")) as EvidenciaClima[];
  } catch {
    return [];
  }
}

/**
 * Registra o clima no local e momento da execução de uma nota. `instante` pode ter horário
 * ("AAAA-MM-DDTHH:MM", ex.: enviado pelo app da equipe ao concluir) ou só a data (planilha):
 * nesse caso guarda o pior caso do dia. Substitui um registro anterior da mesma nota.
 */
export async function registrarEvidencia(
  notaId: string,
  local: LatLng,
  instante: string,
): Promise<EvidenciaClima> {
  const dia = instante.slice(0, 10);
  const prev = await previsaoServidor([local], dia);
  const horas = prev.celulas[celula(local, prev.passo).chave] ?? [];
  if (!horas.length) throw new Error(prev.aviso ?? `Sem dados de clima para ${dia} neste local.`);
  const temHora = instante.length >= 13;
  const hora = temHora
    ? horas.find((h) => h.hora.slice(0, 13) === instante.slice(0, 13))
    : undefined;
  const ev: EvidenciaClima = {
    notaId,
    local,
    instante,
    tipo: hora ? "hora" : "dia",
    condicao: hora ? { ...piorCaso([hora]) } : piorCaso(horas),
    fonte: `${prev.provedor} (célula ${celula(local, prev.passo).chave})`,
    registradaEm: new Date().toISOString(),
  };
  const lista = (await listarEvidencias()).filter((x) => x.notaId !== notaId);
  lista.push(ev);
  await mkdir(pastaDados(), { recursive: true });
  await writeFile(arquivoEvidencias(), JSON.stringify(lista, null, 1));
  return ev;
}
