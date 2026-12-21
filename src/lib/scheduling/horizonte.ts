/**
 * Programação de vários dias (Fase 7).
 *
 *   programarHorizonte({ paradas, equipes, dias, climaDoDia, ... })
 *     → { dias: [{ dia, rotas, naoAtendidas }], naoAtendidas, remarcadas }
 *
 * Os dias são programados em ordem, cada um com `programar()` (mesmas regras do dia a dia:
 * regiões sem cruzamento, uma equipe por cidade/bairro, restrições, SLA do dia). O que não
 * coube num dia volta para a fila do dia seguinte e disputa pela prioridade normal — por isso
 * uma nota barrada pelo clima vai sozinha para o próximo dia bom sem passar na frente de uma
 * mais urgente. O SLA é recalculado para cada dia (a nota que espera fica mais urgente).
 */
import type { Configuracao, Equipe, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import type { DistanciaFn } from "@/lib/routing/distance";
import type { ClimaFn } from "./contexto";
import { horaParaMin } from "@/lib/routing/metrics";
import { programar, type ResultadoProgramacao } from "./index";
import { limitesUltrapassados } from "./restricoes/clima";
import type { ViagemFn } from "./modelo";

export interface EntradaHorizonte {
  paradas: Parada[];
  equipes: Equipe[];
  cfg: Configuracao;
  dist: DistanciaFn;
  /** Dias a programar, em ordem ("AAAA-MM-DD"). Ver diasDoHorizonte. */
  dias: string[];
  /** Viagem de cada dia (pico, bloqueios). Ausente = velocidade da configuração. */
  viagemDoDia?: ((dia: string) => ViagemFn | undefined) | undefined;
  /** Previsão do tempo de cada dia. Ausente/undefined = sem previsão naquele dia. */
  climaDoDia?: ((dia: string) => ClimaFn | undefined) | undefined;
  /** Equipes disponíveis em cada dia (folgas, férias). Padrão: as ativas, todos os dias. */
  equipesDoDia?: ((dia: string, equipes: Equipe[]) => Equipe[]) | undefined;
  agora?: Date | undefined;
}

export interface DiaProgramado {
  dia: string;
  /** Rotas por equipe. */
  rotas: Rotas;
  /** Equipes que saíram no dia. */
  equipes: Equipe[];
  /** O que ficou para depois neste dia (com o motivo do dia). */
  naoAtendidas: NaoAtendida[];
  resultado: ResultadoProgramacao;
}

export interface Remarcacao {
  visitaId: string;
  /** Primeiro dia em que a nota foi barrada pelo clima. */
  de: string;
  /** Dia em que ela entrou na programação (null = não coube no horizonte). */
  para: string | null;
}

export interface ResultadoHorizonte {
  dias: DiaProgramado[];
  /** Dia programado de cada nota. */
  diaDaNota: Map<string, string>;
  /** Notas que não couberam em nenhum dia, com o motivo do último dia tentado. */
  naoAtendidas: NaoAtendida[];
  /** Notas barradas pelo clima e levadas para um dia seguinte. */
  remarcadas: Remarcacao[];
  tempoMs: number;
}

const CLIMA: NaoAtendida["motivo"] = "Restrição climática";

/** "AAAA-MM-DD" → meia-noite local. */
function dataLocal(iso: string): Date {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(a!, m! - 1, d!);
}

/** Próximos `n` dias a partir de `inicio` (inclusive), pulando os dias sem expediente. */
export function diasDoHorizonte(
  inicio: string,
  n: number,
  opcoes: { sabado?: boolean; domingo?: boolean } = {},
): string[] {
  const r: string[] = [];
  const d = new Date(`${inicio}T12:00:00Z`);
  for (let guarda = 0; r.length < n && guarda < n * 3 + 7; guarda++) {
    const dow = d.getUTCDay();
    if ((dow !== 6 || opcoes.sabado) && (dow !== 0 || opcoes.domingo))
      r.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return r;
}

/**
 * O clima do dia impede a nota em todo o expediente? (nenhuma faixa contínua, começando de hora
 * em hora, respeita os limites). Sem previsão para o local = não impede.
 */
export function climaImpedeNoDia(
  visita: Parada,
  clima: ClimaFn | undefined,
  expediente: { inicioMin: number; fimMin: number },
): boolean {
  const limites = visita.requisitos?.clima;
  if (!limites || !clima) return false;
  const dur = Math.max(1, visita.tempoMin);
  let semPrevisao = true;
  for (let ini = expediente.inicioMin; ini + dur <= expediente.fimMin; ini += 60) {
    const horas = clima(visita, ini, ini + dur);
    if (!horas) continue;
    semPrevisao = false;
    if (horas.every((h) => limitesUltrapassados(limites, h).length === 0)) return false;
  }
  return !semPrevisao;
}

export function programarHorizonte(e: EntradaHorizonte): ResultadoHorizonte {
  const t0 = performance.now();
  let pendentes = [...e.paradas];
  const dias: DiaProgramado[] = [];
  const diaDaNota = new Map<string, string>();
  const barradaEm = new Map<string, string>();
  let ultimas: NaoAtendida[] = [];
  for (const dia of e.dias) {
    if (!pendentes.length) break;
    const ativas = e.equipes.filter((x) => x.ativa);
    const disponiveis = e.equipesDoDia ? e.equipesDoDia(dia, ativas) : ativas;
    const clima = e.climaDoDia?.(dia);
    const r = programar({
      paradas: pendentes,
      equipes: disponiveis,
      fixas: {},
      cfg: e.cfg,
      dist: e.dist,
      viagem: e.viagemDoDia?.(dia),
      clima,
      agora: e.agora,
      dataPlano: dataLocal(dia),
    });
    const feitas = new Set<string>();
    for (const ids of Object.values(r.rotas))
      for (const id of ids) {
        feitas.add(id);
        diaDaNota.set(id, dia);
      }
    // Barrada pelo clima: o motor dá o primeiro motivo que encontrou (ex.: limite de serviços);
    // se a previsão do dia não deixa a nota em nenhum horário, o motivo do dia é o clima.
    const porId = new Map(pendentes.map((p) => [p.id, p]));
    const inicio = Math.min(
      ...disponiveis.map((x) => horaParaMin(x.inicioJornada ?? e.cfg.horaInicio)),
    );
    const fim = Math.max(
      ...disponiveis.map(
        (x) => horaParaMin(x.inicioJornada ?? e.cfg.horaInicio) + x.jornadaHoras * 60,
      ),
    );
    const naoAtendidas = r.naoAtendidas.map((n) => {
      const v = porId.get(n.idEquipamento);
      const barrada =
        n.motivo === CLIMA ||
        (!!v &&
          disponiveis.length > 0 &&
          climaImpedeNoDia(v, clima, { inicioMin: inicio, fimMin: fim }));
      if (!barrada) return n;
      if (!barradaEm.has(n.idEquipamento)) barradaEm.set(n.idEquipamento, dia);
      return n.motivo === CLIMA
        ? n
        : {
            ...n,
            motivo: CLIMA,
            detalhes: [`Previsão de ${dia} impede o serviço em todo o expediente`],
          };
    });
    dias.push({ dia, rotas: r.rotas, equipes: disponiveis, naoAtendidas, resultado: r });
    ultimas = naoAtendidas;
    pendentes = pendentes.filter((p) => !feitas.has(p.id));
  }
  const restantes = new Set(pendentes.map((p) => p.id));
  const naoAtendidas = ultimas.filter((n) => restantes.has(n.idEquipamento));
  // Notas que nem chegaram a ser tentadas (horizonte vazio) também aparecem.
  for (const p of pendentes)
    if (!naoAtendidas.some((n) => n.idEquipamento === p.id))
      naoAtendidas.push({ idEquipamento: p.id, motivo: "Sem equipe disponível" });
  const remarcadas: Remarcacao[] = [...barradaEm].map(([visitaId, de]) => ({
    visitaId,
    de,
    para: diaDaNota.get(visitaId) ?? null,
  }));
  return { dias, diaDaNota, naoAtendidas, remarcadas, tempoMs: performance.now() - t0 };
}
