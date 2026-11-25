import type { Parada } from "@/lib/domain/types";
import type { Contexto, Recurso } from "../contexto";
import type { CodigoRestricao, Violacao } from "../modelo";
import type { RotaSimulada } from "../simulacao";

/**
 * Restrição dura: nunca é violada pelo motor. Se uma visita não cabe sem violar,
 * ela fica sem atribuição com o motivo correspondente.
 *
 * - `compatibilidade`: visita × equipe, independe da ordem da rota (filtro barato).
 * - `rota`: verificada sobre a linha do tempo simulada da equipe.
 */
export interface RestricaoDura {
  codigo: CodigoRestricao;
  descricao: string;
  compatibilidade?(visita: Parada, recurso: Recurso, ctx: Contexto): Violacao | null;
  rota?(rota: RotaSimulada, ctx: Contexto): Violacao[];
}
