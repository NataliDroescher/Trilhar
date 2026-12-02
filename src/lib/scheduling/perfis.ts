/**
 * Perfis de programação. Um perfil define a estratégia do motor e como os objetivos
 * suaves são combinados (pesos e ordem). Os pesos não ficam fixos no código: o perfil
 * "otimizado" aceita pesos personalizados (cfg.pesos), e perfis por cliente podem ser
 * carregados de fora e validados com `esquemaPerfil`.
 *
 * Todos os perfis trabalham dentro das regiões convexas de cada equipe (regioes.ts), para
 * que rotas de equipes diferentes não se cruzem. "prioridade" e "menor_roteiro" usam a
 * distribuição original de src/lib/routing/autoAssign.ts limitada a essas regiões, com as
 * restrições duras novas (caracterizado por src/test/lib/legado.snapshot.test.ts).
 */
import { z } from "zod";
import type { Configuracao } from "@/lib/domain/types";
import type { CodigoObjetivo } from "./modelo";
import type { Custos } from "./objetivos";

const CODIGOS_OBJETIVO = [
  "naoAtendidas",
  "prioridade",
  "deslocamento",
  "horaExtra",
  "equilibrio",
  "preferenciaHorario",
  "superqualificacao",
  "estabilidade",
] as const satisfies readonly CodigoObjetivo[];

export const esquemaPerfil = z.object({
  id: z.string().min(1),
  nome: z.string().min(1),
  descricao: z.string().default(""),
  estrategia: z.enum(["legado", "otimizador"]),
  criterioLegado: z.enum(["prioridade", "menor_roteiro"]).optional(),
  /** ponderado = soma dos custos × peso; lexicografico = compara objetivo a objetivo na ordem da lista. */
  modo: z.enum(["ponderado", "lexicografico"]),
  objetivos: z.array(
    z.object({ codigo: z.enum(CODIGOS_OBJETIVO), peso: z.number().min(0).max(1000) }),
  ),
});

export type Perfil = z.infer<typeof esquemaPerfil>;

export const PERFIS: Perfil[] = [
  {
    id: "prioridade",
    nome: "Por prioridade",
    descricao:
      "Prioridades altas entram primeiro; datas mais antigas desempatam. Equivale a prioridade peso 2 e deslocamento peso 1.",
    estrategia: "legado",
    criterioLegado: "prioridade",
    modo: "ponderado",
    objetivos: [
      { codigo: "naoAtendidas", peso: 10 },
      { codigo: "prioridade", peso: 2 },
      { codigo: "deslocamento", peso: 1 },
    ],
  },
  {
    id: "menor_roteiro",
    nome: "Por menor roteiro",
    descricao:
      "Agrupa por proximidade e reduz o trajeto; prioridade desempata. Equivale a deslocamento peso 2 e prioridade peso 1.",
    estrategia: "legado",
    criterioLegado: "menor_roteiro",
    modo: "ponderado",
    objetivos: [
      { codigo: "naoAtendidas", peso: 10 },
      { codigo: "deslocamento", peso: 2 },
      { codigo: "prioridade", peso: 1 },
    ],
  },
  {
    id: "otimizado",
    nome: "Otimizado (pesos)",
    descricao:
      "Novo motor: inserção por arrependimento + busca local, com todos os objetivos e pesos ajustáveis.",
    estrategia: "otimizador",
    modo: "ponderado",
    objetivos: [
      { codigo: "naoAtendidas", peso: 10 },
      { codigo: "prioridade", peso: 2 },
      { codigo: "deslocamento", peso: 1 },
      { codigo: "horaExtra", peso: 5 },
      { codigo: "equilibrio", peso: 0.5 },
      { codigo: "preferenciaHorario", peso: 2 },
      { codigo: "superqualificacao", peso: 0.5 },
      { codigo: "estabilidade", peso: 5 },
    ],
  },
];

export function perfilPorId(id: string | undefined): Perfil {
  return PERFIS.find((p) => p.id === id) ?? PERFIS[0]!;
}

/** Perfil da configuração, com os pesos personalizados aplicados ao perfil "otimizado". */
export function resolverPerfil(cfg: Pick<Configuracao, "perfilId" | "pesos">): Perfil {
  const base = perfilPorId(cfg.perfilId);
  if (base.estrategia !== "otimizador" || !cfg.pesos) return base;
  const pesos = cfg.pesos;
  return {
    ...base,
    objetivos: base.objetivos.map((o) => {
      const p = pesos[o.codigo];
      return typeof p === "number" && Number.isFinite(p) && p >= 0 ? { ...o, peso: p } : o;
    }),
  };
}

export function custoPonderado(c: Custos, perfil: Perfil): number {
  return perfil.objetivos.reduce((s, o) => s + o.peso * c[o.codigo], 0);
}

/** < 0 se `a` é melhor que `b`. */
export function compararCustos(a: Custos, b: Custos, perfil: Perfil): number {
  if (perfil.modo === "ponderado") return custoPonderado(a, perfil) - custoPonderado(b, perfil);
  for (const o of perfil.objetivos) {
    const d = o.peso * (a[o.codigo] - b[o.codigo]);
    if (Math.abs(d) > 1e-6) return d;
  }
  return 0;
}
