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
import { areaParaPoligonos, pontoNaArea, trajetoCruzaArea, type Area } from "./geometria";
import type { AnelLngLat } from "./tipos";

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
  /**
   * Bloqueio: minutos extras para contornar quando o trajeto só atravessa a área. É a
   * estimativa usada enquanto o desvio real (rota pelas ruas evitando a área) não foi calculado.
   */
  desvioMin?: number | undefined;
  /** manual = cadastrado pelo planejador; automatico = lido do mapa público de interdições. */
  origem?: "manual" | "automatico" | undefined;
}

/** Desvio real de um trecho (rota pelas ruas evitando os bloqueios ativos). */
export interface DesvioReal {
  km: number;
  min: number;
}

/** Chave do desvio de um trecho a→b (independe do horário; os bloqueios ativos entram no cálculo). */
export function chaveDesvio(a: LatLng, b: LatLng): string {
  return `${a.lat.toFixed(5)},${a.lng.toFixed(5)}>${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;
}

/** Bloqueios (tipo bloqueio, ativos) que valem em algum momento do dia programado. */
export function bloqueiosDoDia(bloqueios: BloqueioViagem[], dataPlano: Date): BloqueioViagem[] {
  const ini = dataPlano.getTime();
  const fim = ini + 86_400_000;
  return bloqueios.filter(
    (b) =>
      b.ativo &&
      b.tipo === "bloqueio" &&
      new Date(b.inicio).getTime() < fim &&
      new Date(b.fim).getTime() > ini,
  );
}

/** Polígonos a evitar no traçado e no desvio real (bloqueios do dia). */
export function poligonosEvitar(bloqueios: BloqueioViagem[], dataPlano: Date): AnelLngLat[] {
  return bloqueiosDoDia(bloqueios, dataPlano).flatMap((b) => areaParaPoligonos(b.area));
}

/** Assinatura dos bloqueios do dia (muda quando um bloqueio entra, sai ou muda de área). */
export function assinaturaBloqueios(bloqueios: BloqueioViagem[], dataPlano: Date): string {
  const s = JSON.stringify(
    bloqueiosDoDia(bloqueios, dataPlano)
      .map((b) => [b.id, b.area])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${dataPlano.toISOString().slice(0, 10)}:${h.toString(36)}`;
}

/** Bloqueios ativos no instante. */
export function bloqueiosAtivos(
  bloqueios: BloqueioViagem[],
  quando: number,
  tipo: BloqueioViagem["tipo"] = "bloqueio",
): BloqueioViagem[] {
  return bloqueios.filter(
    (b) =>
      b.ativo &&
      b.tipo === tipo &&
      quando >= new Date(b.inicio).getTime() &&
      quando < new Date(b.fim).getTime(),
  );
}

/**
 * Trechos que atravessam um bloqueio ativo sem terminar dentro dele: são os que precisam do
 * desvio real pelas ruas. `pernas` = [origem, destino, minuto de partida].
 */
export function trechosComBloqueio(
  pernas: [LatLng, LatLng, number][],
  ajustes: Pick<AjustesViagem, "bloqueios">,
  dataPlano: Date,
): { a: LatLng; b: LatLng }[] {
  const vistos = new Map<string, { a: LatLng; b: LatLng }>();
  for (const [a, b, partida] of pernas) {
    const k = chaveDesvio(a, b);
    if (vistos.has(k)) continue;
    const ativos = bloqueiosAtivos(ajustes.bloqueios, instante(dataPlano, partida));
    if (
      ativos.some(
        (bl) =>
          !pontoNaArea(b, bl.area) && !pontoNaArea(a, bl.area) && trajetoCruzaArea(a, b, bl.area),
      )
    )
      vistos.set(k, { a, b });
  }
  return [...vistos.values()];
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
  /**
   * Desvios reais já calculados (rota pelas ruas evitando os bloqueios). Só valem enquanto a
   * `assinatura` for a dos bloqueios atuais: mudou um bloqueio, a estimativa volta até recalcular.
   */
  desviosReais?: { assinatura: string; trechos: Record<string, DesvioReal> } | undefined;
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
  /** Desvios reais já calculados (chaveDesvio → km/min pelas ruas evitando os bloqueios). */
  desvios?: ReadonlyMap<string, DesvioReal>,
): (a: LatLng, b: LatLng, partidaMin: number) => ViagemAjustada {
  const multiplicadores = ajustes.multiplicadores.filter((m) => m.ativo && m.fator > 0);
  const bloqueios = ajustes.bloqueios.filter((b) => b.ativo);
  const zonas = ajustes.zonasRisco.filter((z) => z.ativo && z.penalidadeMin > 0);
  const dr = ajustes.desviosReais;
  const reais =
    desvios ??
    (dr && dr.assinatura === assinaturaBloqueios(ajustes.bloqueios, dataPlano)
      ? new Map(Object.entries(dr.trechos))
      : undefined);
  if (!multiplicadores.length && !bloqueios.length && !zonas.length) return base;

  return (a, b, partidaMin) => {
    const v = base(a, b, partidaMin);
    let min = v.min;
    let km = v.km;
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
    const atravessados: BloqueioViagem[] = [];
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
        atravessados.push(bl);
      }
    }
    if (atravessados.length && !bloqueio) {
      const real = reais?.get(chaveDesvio(a, b));
      if (real) {
        // Rota pelas ruas evitando todos os bloqueios ativos: substitui o trecho inteiro.
        const extra = Math.max(0, real.min - v.min);
        min = v.min > 0 ? (min * real.min) / v.min : real.min;
        km = real.km;
        notas.push(
          `Desvio real: ${atravessados.map((x) => x.descricao).join("; ")} (+${Math.round(extra)} min)`,
        );
      } else
        for (const bl of atravessados) {
          min += bl.desvioMin ?? 15;
          notas.push(`Desvio estimado: ${bl.descricao} (+${bl.desvioMin ?? 15} min)`);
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

    const r: ViagemAjustada = { km, min };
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
