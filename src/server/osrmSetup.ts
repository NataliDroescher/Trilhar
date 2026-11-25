/**
 * Assistente do OSRM local: verifica requisitos e executa, em segundo plano, os passos de
 * docker/osrm (baixar o mapa, osrm-extract/partition/customize, docker compose up) e depois
 * grava OSRM_URL no .env. O progresso é consultado pela tela (statusOsrm).
 */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rm, statfs, writeFile } from "node:fs/promises";
import { totalmem } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { atualizarEnv } from "./configLocal";

export const REGIOES = {
  porto_alegre: {
    nome: "Porto Alegre e região (BBBike, ~25 MB)",
    url: "https://download.bbbike.org/osm/bbbike/PortoAlegre/PortoAlegre.osm.pbf",
    ramMinGb: 4,
    discoMinGb: 2,
  },
  sul: {
    nome: "Região Sul do Brasil (Geofabrik, ~430 MB)",
    url: "https://download.geofabrik.de/south-america/brazil/sul-latest.osm.pbf",
    ramMinGb: 8,
    discoMinGb: 8,
  },
} as const;
export type RegiaoOsrm = keyof typeof REGIOES;

const IMAGEM = "ghcr.io/project-osrm/osrm-backend:v5.27.1";
const URL_LOCAL = "http://localhost:5000";
const pastaOsrm = () => path.resolve(process.cwd(), "docker/osrm");
const pastaDados = () => path.join(pastaOsrm(), "dados");

export type EtapaOsrm =
  | "parado"
  | "download"
  | "extract"
  | "partition"
  | "customize"
  | "subir"
  | "verificar"
  | "pronto"
  | "erro";

export interface StatusOsrm {
  etapa: EtapaOsrm;
  regiao: RegiaoOsrm | null;
  progresso: number | null; // 0..1 no download
  log: string[];
  erro: string | null;
}

const estado: StatusOsrm = { etapa: "parado", regiao: null, progresso: null, log: [], erro: null };

function registrar(linha: string) {
  const l = linha.trim();
  if (!l) return;
  estado.log.push(l);
  if (estado.log.length > 300) estado.log.splice(0, estado.log.length - 300);
}

function executar(
  cmd: string,
  args: string[],
  cwd?: string,
): Promise<{ codigo: number; saida: string }> {
  return new Promise((resolve) => {
    let saida = "";
    let filho;
    try {
      filho = spawn(cmd, args, { cwd, windowsHide: true });
    } catch (e) {
      resolve({ codigo: -1, saida: String(e) });
      return;
    }
    const ler = (b: Buffer) => {
      const t = b.toString();
      saida += t;
      t.split(/\r?\n/).forEach(registrar);
    };
    filho.stdout?.on("data", ler);
    filho.stderr?.on("data", ler);
    filho.on("error", (e) => resolve({ codigo: -1, saida: saida + String(e) }));
    filho.on("close", (codigo) => resolve({ codigo: codigo ?? -1, saida }));
  });
}

/** Execução silenciosa (sem log) para checagens. */
function checar(cmd: string, args: string[]): Promise<{ codigo: number; saida: string }> {
  return new Promise((resolve) => {
    let saida = "";
    try {
      const f = spawn(cmd, args, { windowsHide: true });
      f.stdout?.on("data", (b: Buffer) => (saida += b.toString()));
      f.stderr?.on("data", (b: Buffer) => (saida += b.toString()));
      f.on("error", () => resolve({ codigo: -1, saida }));
      f.on("close", (c) => resolve({ codigo: c ?? -1, saida }));
    } catch {
      resolve({ codigo: -1, saida });
    }
  });
}

export async function osrmResponde(url: string): Promise<boolean> {
  try {
    const r = await fetch(`${url.replace(/\/+$/, "")}/nearest/v1/driving/0,0`, {
      signal: AbortSignal.timeout(2000),
    });
    return r.status < 500;
  } catch {
    return false;
  }
}

export interface RequisitosOsrm {
  dockerInstalado: boolean;
  dockerRodando: boolean;
  ramGb: number;
  discoLivreGb: number | null;
  dadosPreparados: RegiaoOsrm | null;
  servidorLocalResponde: boolean;
}

export async function requisitosOsrm(): Promise<RequisitosOsrm> {
  const versao = await checar("docker", ["version", "--format", "{{.Client.Version}}"]);
  const servidor =
    versao.codigo === -1
      ? { codigo: -1 }
      : await checar("docker", ["info", "--format", "{{.ServerVersion}}"]);
  let discoLivreGb: number | null = null;
  try {
    const s = await statfs(process.cwd());
    discoLivreGb = Math.round(((s.bavail * s.bsize) / 1024 ** 3) * 10) / 10;
  } catch {
    discoLivreGb = null;
  }
  let dadosPreparados: RegiaoOsrm | null = null;
  try {
    const arquivos = await readdir(pastaDados());
    if (arquivos.includes("regiao.osrm.mldgr"))
      dadosPreparados =
        ((await readFile(path.join(pastaDados(), "regiao.txt"), "utf8")).trim() as RegiaoOsrm) ||
        null;
  } catch {
    dadosPreparados = null;
  }
  return {
    dockerInstalado:
      versao.codigo !== -1 && !/not recognized|não é reconhecido/i.test(versao.saida),
    dockerRodando: servidor.codigo === 0,
    ramGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
    discoLivreGb,
    dadosPreparados,
    servidorLocalResponde: await osrmResponde(URL_LOCAL),
  };
}

export function statusOsrm(): StatusOsrm {
  return { ...estado, log: estado.log.slice(-80) };
}

const emAndamento = () => !["parado", "pronto", "erro"].includes(estado.etapa);

async function baixar(url: string, destino: string) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download falhou (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  let recebidos = 0;
  const corpo = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
  corpo.on("data", (c: Buffer) => {
    recebidos += c.length;
    estado.progresso = total ? recebidos / total : null;
  });
  await pipeline(corpo, createWriteStream(destino));
  registrar(`Download concluído: ${(recebidos / 1024 ** 2).toFixed(1)} MB`);
}

async function etapaDocker(etapa: EtapaOsrm, args: string[]) {
  estado.etapa = etapa;
  registrar(`> docker ${args.join(" ")}`);
  const r = await executar("docker", args, pastaOsrm());
  if (r.codigo !== 0) throw new Error(`Etapa "${etapa}" falhou (código ${r.codigo}). Veja o log.`);
}

/** Inicia o preparo em segundo plano. Devolve o status inicial. */
export async function iniciarOsrm(regiao: RegiaoOsrm): Promise<StatusOsrm> {
  if (emAndamento()) return statusOsrm();
  const req = await requisitosOsrm();
  if (!req.dockerInstalado) throw new Error("Docker não está instalado nesta máquina.");
  if (!req.dockerRodando)
    throw new Error(
      "O Docker está instalado, mas não está rodando. Abra o Docker Desktop e tente de novo.",
    );
  Object.assign(estado, { etapa: "download", regiao, progresso: 0, log: [], erro: null });
  void (async () => {
    try {
      const dados = pastaDados();
      const volume = `${dados}:/data`;
      if (req.dadosPreparados !== regiao) {
        await rm(dados, { recursive: true, force: true });
        await mkdir(dados, { recursive: true });
        registrar(`Baixando ${REGIOES[regiao].nome}…`);
        await baixar(REGIOES[regiao].url, path.join(dados, "regiao.osm.pbf"));
        estado.progresso = null;
        await etapaDocker("extract", [
          "run",
          "--rm",
          "-v",
          volume,
          IMAGEM,
          "osrm-extract",
          "-p",
          "/opt/car.lua",
          "/data/regiao.osm.pbf",
        ]);
        await etapaDocker("partition", [
          "run",
          "--rm",
          "-v",
          volume,
          IMAGEM,
          "osrm-partition",
          "/data/regiao.osrm",
        ]);
        await etapaDocker("customize", [
          "run",
          "--rm",
          "-v",
          volume,
          IMAGEM,
          "osrm-customize",
          "/data/regiao.osrm",
        ]);
        await writeFile(path.join(dados, "regiao.txt"), regiao);
      } else registrar("Dados já preparados para esta região; só subindo o servidor.");
      await etapaDocker("subir", ["compose", "up", "-d"]);
      estado.etapa = "verificar";
      registrar("Aguardando o OSRM responder…");
      for (let i = 0; i < 60 && !(await osrmResponde(URL_LOCAL)); i++)
        await new Promise((r) => setTimeout(r, 2000));
      if (!(await osrmResponde(URL_LOCAL)))
        throw new Error("O container subiu, mas o OSRM não respondeu em http://localhost:5000.");
      await atualizarEnv({ OSRM_URL: URL_LOCAL });
      registrar("OSRM pronto e configurado (OSRM_URL gravado no .env).");
      estado.etapa = "pronto";
    } catch (e) {
      estado.erro = e instanceof Error ? e.message : String(e);
      estado.etapa = "erro";
      registrar(`Erro: ${estado.erro}`);
    }
  })();
  return statusOsrm();
}

export async function pararOsrm(): Promise<void> {
  await executar("docker", ["compose", "down"], pastaOsrm());
}
