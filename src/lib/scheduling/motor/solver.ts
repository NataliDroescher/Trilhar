/**
 * Contrato entre o motor e as estratégias de solução.
 *
 * A camada de restrições (../restricoes) e de objetivos (../objetivos) não conhece o solver.
 * Para trocar a heurística por um solver externo (ex.: OR-Tools num microserviço Python),
 * basta implementar `Solver` traduzindo `EntradaMotor` para o formato do solver e validando
 * a resposta com `EstadoSolucao.violacoes()`.
 */
import type { Equipe, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import type { Contexto } from "../contexto";
import type { Violacao } from "../modelo";
import type { Custos } from "../objetivos";
import type { Perfil } from "../perfis";

export interface EntradaMotor {
  /** Visitas a distribuir (não travadas). */
  visitas: Parada[];
  equipes: Equipe[];
  /** Visitas travadas por equipe (o planejador decidiu; o motor não muda a equipe). */
  fixas: Record<string, Parada[]>;
  ctx: Contexto;
  perfil: Perfil;
}

export interface ResultadoMotor {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  custos: Custos;
  /** Violações que restaram apenas por imposição do planejador (visitas travadas). */
  alertas: Violacao[];
}

export interface OpcoesSolver {
  /** Limite de passadas da busca local. */
  maxIteracoes?: number;
  /** Limite de tempo da busca local (ms). */
  tempoMaxMs?: number;
}

export interface Solver {
  id: string;
  resolver(entrada: EntradaMotor, opcoes?: OpcoesSolver): ResultadoMotor;
}
