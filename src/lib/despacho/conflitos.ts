/**
 * Conflitos da programação em tela, por equipe. Só junta o que as regras do motor já calculam:
 * limites e restrições (métricas), cruzamento de rotas e cidade/bairro com duas equipes.
 */
import type { Configuracao, Equipe, Parada } from "@/lib/domain/types";
import type { MetricasRota } from "@/lib/routing/metrics";
import {
  exclusividadeAtiva,
  nomeTerritorio,
  territorioDaVisita,
} from "@/lib/scheduling/territorio";

export interface CruzamentoNaTela {
  equipes: [string, string];
  nomes: [string, string];
  visitas: string[];
  ponto: { lat: number; lng: number };
}

export interface ConflitoEquipe {
  tipo: "limite" | "restricao" | "cruzamento" | "territorio";
  texto: string;
  visitas: string[];
}

export interface LugarDividido {
  nome: string;
  equipes: string[];
  visitas: string[];
}

interface RoteiroBase {
  equipe: Equipe;
  paradas: Parada[];
  metricas: MetricasRota;
}

/** Cidades/bairros atendidos por mais de uma equipe no dia (proibido pela exclusividade). */
export function lugaresDivididos(
  roteiros: Pick<RoteiroBase, "equipe" | "paradas">[],
  cfg: Pick<Configuracao, "cidadesPorBairro" | "exclusividadeTerritorio">,
): LugarDividido[] {
  if (!exclusividadeAtiva(cfg)) return [];
  const lugares = new Map<string, { nome: string; equipes: Set<string>; visitas: string[] }>();
  for (const r of roteiros)
    for (const p of r.paradas) {
      const t = territorioDaVisita(p, cfg);
      if (!t) continue;
      const l = lugares.get(t) ?? {
        nome: nomeTerritorio(p, t),
        equipes: new Set<string>(),
        visitas: [],
      };
      l.equipes.add(r.equipe.id);
      l.visitas.push(p.id);
      lugares.set(t, l);
    }
  return [...lugares.values()]
    .filter((l) => l.equipes.size > 1)
    .map((l) => ({ nome: l.nome, equipes: [...l.equipes], visitas: l.visitas }));
}

export function conflitosPorEquipe(
  roteiros: RoteiroBase[],
  cruzamentos: CruzamentoNaTela[],
  cfg: Pick<Configuracao, "cidadesPorBairro" | "exclusividadeTerritorio">,
): Map<string, ConflitoEquipe[]> {
  const mapa = new Map<string, ConflitoEquipe[]>();
  const juntar = (id: string, c: ConflitoEquipe) => mapa.set(id, [...(mapa.get(id) ?? []), c]);
  const nome = new Map(roteiros.map((r) => [r.equipe.id, r.equipe.nome]));

  for (const l of lugaresDivididos(roteiros, cfg))
    for (const id of l.equipes) {
      const outras = l.equipes.filter((x) => x !== id).map((x) => nome.get(x) ?? x);
      const minhas = new Set(roteiros.find((r) => r.equipe.id === id)?.paradas.map((p) => p.id));
      juntar(id, {
        tipo: "territorio",
        texto: `${l.nome} também está com ${outras.join(", ")}`,
        visitas: l.visitas.filter((v) => minhas.has(v)),
      });
    }

  for (const c of cruzamentos)
    c.equipes.forEach((id, i) =>
      juntar(id, {
        tipo: "cruzamento",
        texto: `A rota cruza com a de ${c.nomes[i === 0 ? 1 : 0]}`,
        visitas: c.visitas,
      }),
    );

  for (const { equipe, metricas: m } of roteiros) {
    if (m.violacoes.jornada)
      juntar(equipe.id, { tipo: "limite", texto: "Passa da jornada", visitas: [] });
    if (m.violacoes.km)
      juntar(equipe.id, { tipo: "limite", texto: "Passa do limite de KM", visitas: [] });
    if (m.violacoes.servicos)
      juntar(equipe.id, { tipo: "limite", texto: "Passa do limite de serviços", visitas: [] });
    for (const a of m.alertas ?? [])
      juntar(equipe.id, { tipo: "restricao", texto: a, visitas: [] });
  }
  return mapa;
}

/** Conflitos que a operação proíbe: enquanto existirem, a programação não pode ser aprovada. */
export function impedeAprovacao(conflitos: ReadonlyMap<string, ConflitoEquipe[]>): boolean {
  return [...conflitos.values()].some((l) =>
    l.some((c) => c.tipo === "cruzamento" || c.tipo === "territorio"),
  );
}
