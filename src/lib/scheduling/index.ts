/**
 * Ponto de entrada do motor de programação.
 *
 *   programar({ paradas, equipes, fixas, cfg, dist }) → { rotas, naoAtendidas, custos, alertas }
 *
 * O perfil (cfg.perfilId + cfg.pesos) escolhe a estratégia:
 * - "prioridade" / "menor_roteiro": regras originais + restrições duras novas (solverLegado);
 * - "otimizado": inserção por arrependimento + busca local com pesos (solverHeuristico).
 */
import type { Configuracao, Equipe, Parada, Rotas } from "@/lib/domain/types";
import { aplicarOrdemEstrita } from "./ordemEstrita";
import { aplicarSla, FAIXAS_SLA_PADRAO, slaAtivo } from "./sla";
import type { DistanciaFn } from "@/lib/routing/distance";
import { criarContexto, type ClimaFn } from "./contexto";
import type { ViagemFn } from "./modelo";
import { solverLegado } from "./motor/legado";
import { solverHeuristico } from "./motor/otimizador";
import type { OpcoesSolver, ResultadoMotor, Solver } from "./motor/solver";
import { resolverPerfil, type Perfil } from "./perfis";

export interface EntradaProgramacao {
  paradas: Parada[];
  equipes: Equipe[];
  fixas: Record<string, Parada[]>;
  cfg: Configuracao;
  dist: DistanciaFn;
  viagem?: ViagemFn | undefined;
  clima?: ClimaFn | undefined;
  folgaViagem?: ((v: Parada) => number) | undefined;
  agora?: Date | undefined;
  /** 00:00 do dia programado (SLA dinâmico). Padrão: hoje. */
  dataPlano?: Date | undefined;
  /** Plano já combinado (equipe → visitas). Com ele, o perfil otimizado evita mudar atribuições. */
  planoAnterior?: Rotas | undefined;
}

export interface ResultadoProgramacao extends ResultadoMotor {
  perfil: Perfil;
  tempoMs: number;
}

const SOLVERS: Record<Perfil["estrategia"], Solver> = {
  legado: solverLegado,
  otimizador: solverHeuristico,
};

export function programar(
  entrada: EntradaProgramacao,
  perfil: Perfil = resolverPerfil(entrada.cfg),
  opcoes?: OpcoesSolver,
): ResultadoProgramacao {
  const t0 = performance.now();
  const anterior = new Map<string, string>();
  for (const [eq, ids] of Object.entries(entrada.planoAnterior ?? {}))
    for (const id of ids) anterior.set(id, eq);
  const ctx = criarContexto(entrada.cfg, entrada.dist, {
    viagem: entrada.viagem,
    clima: entrada.clima,
    folgaViagem: entrada.folgaViagem,
    agora: entrada.agora,
    dataPlano: entrada.dataPlano,
    planoAnterior: anterior.size ? anterior : undefined,
  });
  // SLA dinâmico só no perfil otimizado: os perfis originais mantêm exatamente o comportamento antigo.
  const usarSla = perfil.estrategia === "otimizador" && slaAtivo(entrada.cfg);
  const faixas = entrada.cfg.faixasSla ?? FAIXAS_SLA_PADRAO;
  const sla = (ps: Parada[]) => (usarSla ? aplicarSla(ps, ctx.dataPlano, faixas) : ps);
  const fixas: Record<string, Parada[]> = {};
  for (const [eq, ps] of Object.entries(entrada.fixas)) fixas[eq] = sla(ps);
  const r = SOLVERS[perfil.estrategia].resolver(
    { visitas: sla(entrada.paradas), equipes: entrada.equipes, fixas, ctx, perfil },
    opcoes,
  );
  if (entrada.cfg.ordemEstritaPrioridade) {
    const todas = new Map(
      [...entrada.paradas, ...Object.values(entrada.fixas).flat()].map((p) => [p.id, p]),
    );
    const travadas = new Set(
      Object.values(entrada.fixas)
        .flat()
        .map((p) => p.id),
    );
    const est = aplicarOrdemEstrita({
      rotas: r.rotas,
      naoAtendidas: r.naoAtendidas,
      equipes: entrada.equipes,
      paradas: todas,
      travadas,
      ctx,
    });
    return { ...r, ...est, perfil, tempoMs: performance.now() - t0 };
  }
  return { ...r, perfil, tempoMs: performance.now() - t0 };
}

export { PERFIS, perfilPorId, resolverPerfil, type Perfil } from "./perfis";
export { OBJETIVOS } from "./objetivos";
