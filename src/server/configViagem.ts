import { provedorOrs } from "@/lib/travel/provedores";
import { atualizarEnv, exigirAcessoLocal, mascarar } from "./configLocal";
import {
  osrmResponde,
  requisitosOsrm,
  statusOsrm,
  type RequisitosOsrm,
  type StatusOsrm,
} from "./osrmSetup";

export interface StatusConfigViagem {
  ors: { configurado: boolean; chave: string | null };
  osrm: {
    url: string | null;
    responde: boolean;
    requisitos: RequisitosOsrm;
    assistente: StatusOsrm;
  };
  podeConfigurar: boolean;
}

const pontosTeste = [
  { lat: -30.0346, lng: -51.2177 },
  { lat: -30.0277, lng: -51.2287 },
];

export async function statusConfigViagem(): Promise<StatusConfigViagem> {
  let podeConfigurar = true;
  try {
    exigirAcessoLocal();
  } catch {
    podeConfigurar = false;
  }
  const url = process.env["OSRM_URL"]?.trim() || null;
  return {
    ors: {
      configurado: !!process.env["ORS_API_KEY"]?.trim(),
      chave: mascarar(process.env["ORS_API_KEY"]?.trim()),
    },
    osrm: {
      url,
      responde: url ? await osrmResponde(url) : false,
      requisitos: await requisitosOsrm(),
      assistente: statusOsrm(),
    },
    podeConfigurar,
  };
}

/** Testa a chave com uma matriz 2×2 real e, se funcionar, grava no .env e passa a usar o ORS. */
export async function salvarChaveOrs(chave: string): Promise<{ ok: true; minutos: number }> {
  exigirAcessoLocal();
  const c = chave.trim();
  if (c.length < 20)
    throw new Error(
      "A chave parece incompleta. Copie a chave inteira do painel do OpenRouteService.",
    );
  const r = await provedorOrs({
    apiKey: c,
    urlBase: process.env["ORS_URL_BASE"]?.trim() || undefined,
  }).calcular([pontosTeste[0]!], [pontosTeste[1]!]);
  const minutos = r.min[0]?.[0];
  if (minutos == null)
    throw new Error("A chave funcionou, mas o ORS não devolveu tempo para o teste.");
  await atualizarEnv({ ORS_API_KEY: c, TRAVEL_PROVIDER: "ors" });
  return { ok: true, minutos };
}

export async function removerChaveOrs(): Promise<void> {
  exigirAcessoLocal();
  await atualizarEnv({ ORS_API_KEY: "", TRAVEL_PROVIDER: "linha_reta" });
}

/** Conecta a um OSRM já existente (ex.: servidor da empresa). */
export async function conectarOsrm(url: string): Promise<void> {
  exigirAcessoLocal();
  const u = url.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s]+$/.test(u)) throw new Error("Informe uma URL como http://localhost:5000");
  if (/router\.project-osrm\.org/i.test(u))
    throw new Error(
      "O servidor público de demonstração do OSRM não pode ser usado em produção. Use um OSRM próprio.",
    );
  if (!(await osrmResponde(u))) throw new Error(`Nenhum OSRM respondeu em ${u}.`);
  await atualizarEnv({ OSRM_URL: u });
}
