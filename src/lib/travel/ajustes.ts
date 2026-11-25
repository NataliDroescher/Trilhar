/**
 * Ajustes sobre o tempo-base de viagem (sem trânsito em tempo real nesta fase):
 *
 * - multiplicadores de horário por região (ex.: pico das 17h–19h no centro, +40%);
 * - bloqueios (via/área interditada) e lentidões (obra, evento) com período, cadastrados pelo planejador;
 * - zonas de risco com penalidade de tempo;
 * - folga extra de deslocamento para notas com SLA apertado (aplicada na simulação).
 *
 * Bloqueio cujo destino está dentro da área torna a visita inacessível no período
 * (restrição dura ACESSO). Trajeto que só atravessa a área recebe o tempo de desvio.
 */
import type { LatLng, Parada } from "@/lib/domain/types";
import { horaParaMin } from "@/lib/routing/metrics";
import type { Viagem, ViagemFn } from "@/lib/scheduling/modelo";
import { pontoNaArea, trajetoCruzaArea, type Area } from "./geometria";

export interface MultiplicadorHorario {
  id: string;
  nome: string;
  ativo: boolean;
  /** null = vale para todos os trajetos. */
  area: Area | null;
  /** 0 = domingo … 6 = sábado; vazio = todos os dias. */
  diasSemana: number[];
  inicio: string; // "HH:MM"
  fim: string; // "HH:MM"
  /** 1,3 = +30%. */
  fator: number;
}

export interface BloqueioViagem {
  id: string;
  descricao: string;
  ativo: boolean;
  tipo: "bloqueio" | "lentidao";
  area: Area;
  /** Data/hora local "AAAA-MM-DDTHH:MM". */
  inicio: string;
  fim: string;
  /** Lentidão: multiplicador do tempo do trajeto que cruza a área. */
  fator?: number | undefined;
  /** Bloqueio: minutos extras para contornar quando o trajeto só atravessa a área. */
  desvioMin?: number | undefined;
}

export interface ZonaRisco {
  id: string;
  nome: string;
  ativo: boolean;
  area: Area;
  penalidadeMin: number;
  /** Faixa do dia em que a penalidade vale ("HH:MM"); vazio = dia todo. */
  inicio?: string | undefined;
  fim?: string | undefined;
}

export interface FolgaSla {
  /** Notas cujo prazo vence em até tantas horas recebem a folga. */
  horasAntesDoPrazo: number;
  folgaMin: number;
}

export interface AjustesViagem {
  multiplicadores: MultiplicadorHorario[];
  bloqueios: BloqueioViagem[];
  zonasRisco: ZonaRisco[];
  folgaSla: FolgaSla;
}

export const AJUSTES_VAZIOS: AjustesViagem = {
  multiplicadores: [],
  bloqueios: [],
  zonasRisco: [],
  folgaSla: { horasAntesDoPrazo: 24, folgaMin: 0 },
};

/** Viagem com os ajustes aplicados e a explicação de cada um. */
export interface ViagemAjustada extends Viagem {
  bloqueio?: string | undefined;
  ajustes?: string[] | undefined;
}

function naFaixa(min: number, inicio: string | undefined, fim: string | undefined): boolean {
  if (!inicio || !fim) return true;
  const i = horaParaMin(inicio);
  const f = horaParaMin(fim);
  const m = ((min % 1440) + 1440) % 1440;
  return i <= f ? m >= i && m < f : m >= i || m < f; // faixa que atravessa a meia-noite
}

function instante(dataPlano: Date, partidaMin: number): number {
  return dataPlano.getTime() + partidaMin * 60_000;
}

/**
 * Envolve uma função de viagem-base com os ajustes do planejador.
 * `dataPlano` = 00:00 do dia programado (os minutos da simulação contam a partir dela).
 */
export function aplicarAjustes(
  base: ViagemFn,
  ajustes: AjustesViagem,
  dataPlano: Date,
): (a: LatLng, b: LatLng, partidaMin: number) => ViagemAjustada {
  const multiplicadores = ajustes.multiplicadores.filter((m) => m.ativo && m.fator > 0);
  const bloqueios = ajustes.bloqueios.filter((b) => b.ativo);
  const zonas = ajustes.zonasRisco.filter((z) => z.ativo && z.penalidadeMin > 0);
  if (!multiplicadores.length && !bloqueios.length && !zonas.length) return base;

  return (a, b, partidaMin) => {
    const v = base(a, b, partidaMin);
    let min = v.min;
    const notas: string[] = [];
    let bloqueio: string | undefined;
    const quando = instante(dataPlano, partidaMin);
    const diaSemana = new Date(quando).getDay();

    let fatorPico = 1;
    let nomePico = "";
    for (const m of multiplicadores) {
      if (m.diasSemana.length && !m.diasSemana.includes(diaSemana)) continue;
      if (!naFaixa(partidaMin, m.inicio, m.fim)) continue;
      if (m.area && !pontoNaArea(a, m.area) && !pontoNaArea(b, m.area)) continue;
      if (m.fator > fatorPico) {
        fatorPico = m.fator;
        nomePico = m.nome;
      }
    }
    if (fatorPico !== 1) {
      min *= fatorPico;
      notas.push(`${nomePico} ×${fatorPico.toLocaleString("pt-BR")}`);
    }

    let fatorLento = 1;
    for (const bl of bloqueios) {
      const ini = new Date(bl.inicio).getTime();
      const fim = new Date(bl.fim).getTime();
      if (!(quando >= ini && quando < fim)) continue;
      if (bl.tipo === "lentidao") {
        if (trajetoCruzaArea(a, b, bl.area) && (bl.fator ?? 1) > fatorLento) {
          fatorLento = bl.fator ?? 1;
          notas.push(`Lentidão: ${bl.descricao}`);
        }
        continue;
      }
      if (pontoNaArea(b, bl.area)) {
        bloqueio = bl.descricao;
        notas.push(`Acesso bloqueado: ${bl.descricao}`);
      } else if (!pontoNaArea(a, bl.area) && trajetoCruzaArea(a, b, bl.area)) {
        min += bl.desvioMin ?? 15;
        notas.push(`Desvio: ${bl.descricao} (+${bl.desvioMin ?? 15} min)`);
      }
    }
    min *= fatorLento;

    for (const z of zonas) {
      if (!naFaixa(partidaMin, z.inicio, z.fim)) continue;
      if (pontoNaArea(b, z.area) || trajetoCruzaArea(a, b, z.area)) {
        min += z.penalidadeMin;
        notas.push(`Zona de risco: ${z.nome} (+${z.penalidadeMin} min)`);
      }
    }

    const r: ViagemAjustada = { km: v.km, min };
    if (bloqueio) r.bloqueio = bloqueio;
    if (notas.length) r.ajustes = notas;
    return r;
  };
}

/** Minutos de folga de deslocamento para visitas com prazo próximo. */
export function folgaPorSla(folga: FolgaSla, agora: Date): (v: Parada) => number {
  if (folga.folgaMin <= 0) return () => 0;
  const limite = agora.getTime() + folga.horasAntesDoPrazo * 3_600_000;
  return (v) => (v.prazo && v.prazo.getTime() <= limite ? folga.folgaMin : 0);
}
