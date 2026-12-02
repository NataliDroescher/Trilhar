/**
 * Depois de programar: confere as rotas pelas ruas (quando o provedor traça ruas) e avisa o
 * planejador. Um cruzamento que sobrou NUNCA passa em silêncio: aparece como erro, com as
 * equipes e as notas, e o ponto fica marcado no mapa.
 */
import { toast } from "sonner";
import type { Equipe, Parada, Rotas } from "@/lib/domain/types";
import type { Contexto } from "@/lib/scheduling/contexto";
import {
  repararCruzamentosRuas,
  type ConflitoRuas,
  type ResultadoReparoRuas,
} from "@/lib/scheduling/cruzamentoRuas";
import type { ConflitoCruzamento } from "@/lib/scheduling/semCruzamento";
import { buscarTracadoCacheado } from "./useTracados";

export async function conferirPelasRuas(opts: {
  provedor: "linha_reta" | "ors" | "osrm";
  rotas: Rotas;
  equipes: Equipe[];
  paradas: ReadonlyMap<string, Parada>;
  travadas: ReadonlySet<string>;
  ctx: Contexto;
  reprogramar?: Parameters<typeof repararCruzamentosRuas>[0]["reprogramar"];
}): Promise<ResultadoReparoRuas | null> {
  const { provedor } = opts;
  if (provedor === "linha_reta") return null;
  return repararCruzamentosRuas({
    rotas: opts.rotas,
    equipes: opts.equipes,
    paradas: opts.paradas,
    travadas: opts.travadas,
    ctx: opts.ctx,
    obterTracado: (pontos) => buscarTracadoCacheado(provedor, pontos),
    reprogramar: opts.reprogramar,
  });
}

const fmtKm = (km: number) => km.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function linhaConflito(c: ConflitoCruzamento | ConflitoRuas): string {
  return `${c.nomes[0]} × ${c.nomes[1]} (notas ${c.visitas.join(", ") || "—"})`;
}

/** Avisos do resultado: conflito (erro), trechos compartilhados (informação) e equilíbrio. */
export function avisarCruzamentos(opts: {
  /** Conflitos em linha reta que o motor não conseguiu reparar. */
  conflitos: ConflitoCruzamento[];
  /** Conferência pelas ruas (null = modo linha reta). */
  ruas: ResultadoReparoRuas | null;
  avisos?: string[];
}) {
  const { ruas } = opts;
  // No modo ruas vale o desenho pelas ruas; equipes sem traçado continuam em linha reta.
  const semTracado = new Set(ruas?.semTracado ?? []);
  const linha = ruas
    ? opts.conflitos.filter((c) => c.equipes.some((e) => semTracado.has(e)))
    : opts.conflitos;
  const todos: (ConflitoCruzamento | ConflitoRuas)[] = [...linha, ...(ruas?.conflitos ?? [])];
  if (todos.length) {
    const pares = [...new Set(todos.map(linhaConflito))];
    toast.error("Programação com conflito: rotas de equipes diferentes se cruzam", {
      description:
        `${todos.length} cruzamento(s) que o reparo não resolveu: ${pares.slice(0, 3).join("; ")}` +
        `${pares.length > 3 ? `; e mais ${pares.length - 3}` : ""}. Os pontos estão marcados em vermelho no mapa.`,
      duration: 20_000,
    });
  }
  if (ruas?.compartilhados.length) {
    const lista = ruas.compartilhados
      .map((c) => `${c.nomes[0]} × ${c.nomes[1]}: ${fmtKm(c.km)} km`)
      .slice(0, 4)
      .join("; ");
    toast.info("Trechos de rua compartilhados (permitido)", {
      description: `${lista}${ruas.compartilhados.length > 4 ? "; …" : ""}. As rotas seguem juntas pela mesma rua, sem se cruzar.`,
      duration: 10_000,
    });
  }
  for (const a of opts.avisos ?? []) toast.warning("Divisão das regiões", { description: a });
}
