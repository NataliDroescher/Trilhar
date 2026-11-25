/**
 * Ponto de entrada do motor de programação.
 *
 *   programar({ paradas, equipes, fixas, cfg, dist }) → { rotas, naoAtendidas, custos, alertas }
 *
 * O perfil (cfg.perfilId + cfg.pesos) escolhe a estratégia:
 * - "prioridade" / "menor_roteiro": regras originais + restrições duras novas (solverLegado);
 * - "otimizado": inserção por arrependimento + busca local com pesos (solverHeuristico).
 */
import type { Configuracao, Equipe, Parada } from "@/lib/domain/types";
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
  const ctx = criarContexto(entrada.cfg, entrada.dist, {
    viagem: entrada.viagem,
    clima: entrada.clima,
    folgaViagem: entrada.folgaViagem,
    agora: entrada.agora,
  });
  const r = SOLVERS[perfil.estrategia].resolver(
    { visitas: entrada.paradas, equipes: entrada.equipes, fixas: entrada.fixas, ctx, perfil },
    opcoes,
  );
  return { ...r, perfil, tempoMs: performance.now() - t0 };
}

export { PERFIS, perfilPorId, resolverPerfil, type Perfil } from "./perfis";
export { OBJETIVOS } from "./objetivos";
