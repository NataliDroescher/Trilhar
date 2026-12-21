import type { MotivoNaoAtendida, Parada } from "@/lib/domain/types";
import type { Contexto, Recurso } from "../contexto";
import type { CodigoRestricao, Violacao } from "../modelo";
import type { RotaSimulada } from "../simulacao";
import { restricaoAcesso } from "./acesso";
import { restricaoClima } from "./clima";
import { restricaoHabilidade } from "./habilidade";
import { restricaoIntervalo } from "./intervalo";
import { restricaoJanela } from "./janela";
import { restricaoJornada } from "./jornada";
import { restricaoKm } from "./km";
import { restricaoMaterial } from "./material";
import { restricaoRaio } from "./raio";
import { restricaoRegiao } from "./regiao";
import { restricaoServicos } from "./servicos";
import { restricaoSincronismo } from "./sincronismo";
import type { RestricaoDura } from "./tipos";

export type { RestricaoDura } from "./tipos";
export { verificarDependencias, calcularLiberacao } from "./dependencia";
export { limitesUltrapassados } from "./clima";

/** Ordem de verificação: as mais baratas e mais explicativas primeiro. */
export const RESTRICOES: RestricaoDura[] = [
  restricaoSincronismo,
  restricaoRegiao,
  restricaoHabilidade,
  restricaoRaio,
  restricaoMaterial,
  restricaoServicos,
  restricaoKm,
  restricaoJornada,
  restricaoIntervalo,
  restricaoJanela,
  restricaoAcesso,
  restricaoClima,
];

export const MOTIVO_POR_CODIGO: Record<CodigoRestricao, MotivoNaoAtendida> = {
  HABILIDADE: "Habilidade/certificação",
  JANELA: "Janela de horário",
  JORNADA: "Jornada",
  INTERVALO: "Intervalo (almoço)",
  MATERIAL: "Material indisponível",
  CLIMA: "Restrição climática",
  DEPENDENCIA: "Dependência pendente",
  RAIO: "Fora do raio da equipe",
  KM: "Limite de KM",
  SERVICOS: "Limite de serviços",
  SINCRONISMO: "Exige mais de uma equipe",
  ACESSO: "Acesso bloqueado",
  REGIAO: "Sem equipe disponível",
  TERRITORIO: "Cidade/bairro de outra equipe",
  SEM_EQUIPE: "Sem equipe disponível",
};

/** Violações estáticas visita × equipe (não dependem da ordem). */
export function verificarCompatibilidade(
  visita: Parada,
  recurso: Recurso,
  ctx: Contexto,
): Violacao[] {
  const r: Violacao[] = [];
  for (const c of RESTRICOES) {
    const v = c.compatibilidade?.(visita, recurso, ctx);
    if (v) r.push(v);
  }
  return r;
}

/** Violações da rota simulada (sem dependências, que são da solução inteira). */
export function verificarRota(rota: RotaSimulada, ctx: Contexto): Violacao[] {
  const r: Violacao[] = [];
  for (const c of RESTRICOES) if (c.rota) r.push(...c.rota(rota, ctx));
  return r;
}
