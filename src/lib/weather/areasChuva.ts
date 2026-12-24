/**
 * Áreas de perigo de chuva para o mapa: para cada área da previsão (~11 km) onde há notas
 * roteirizadas, o pior momento de chuva dentro do horário de trabalho do dia.
 *
 * Os dados são da previsão hora a hora do provedor (Open-Meteo): "chovendo agora" quer dizer
 * "a previsão para a hora atual indica chuva", não uma medição de radar.
 */
import type { LatLng } from "@/lib/domain/types";
import { minutosNoDia } from "./previsao";
import { celula, type PrevisaoDoDia } from "./tipos";

export type NivelChuva = "fraca" | "moderada" | "forte" | "tempestade";

/** Limiares em mm/h (chuva fraca a partir de 0,2; moderada a partir de 1; forte a partir de 5). */
export const LIMIARES_CHUVA = { fraca: 0.2, moderada: 1, forte: 5 } as const;

export interface AreaChuva {
  chave: string;
  /** [[sul, oeste], [norte, leste]] */
  limites: [[number, number], [number, number]];
  nivel: NivelChuva;
  /** Maior chuva prevista no horário de trabalho (mm/h). */
  maxMmH: number;
  tempestade: boolean;
  /** Horas ("HH:00") com chuva a partir do limiar fraco ou tempestade. */
  horas: string[];
  /** A previsão para a hora atual indica chuva (só no dia de hoje). */
  chovendoAgora: boolean;
  /** Notas roteirizadas dentro da área. */
  notas: number;
}

function nivelDe(mmH: number, tempestade: boolean): NivelChuva | null {
  if (tempestade) return "tempestade";
  if (mmH >= LIMIARES_CHUVA.forte) return "forte";
  if (mmH >= LIMIARES_CHUVA.moderada) return "moderada";
  if (mmH >= LIMIARES_CHUVA.fraca) return "fraca";
  return null;
}

/** Limites da célula a partir da chave "i:j@passo". */
function limitesDaChave(chave: string): [[number, number], [number, number]] | null {
  const m = /^(-?\d+):(-?\d+)@([\d.]+)$/.exec(chave);
  if (!m) return null;
  const i = Number(m[1]);
  const j = Number(m[2]);
  const passo = Number(m[3]);
  return [
    [i * passo, j * passo],
    [(i + 1) * passo, (j + 1) * passo],
  ];
}

/**
 * Áreas com chuva prevista entre `inicioMin` e `fimMin` (minutos do dia), só onde há `locais`
 * (as notas roteirizadas). `agoraMin` = minutos do dia agora, se o dia da previsão é hoje.
 */
export function areasDeChuva(opts: {
  previsao: PrevisaoDoDia | null;
  locais: LatLng[];
  inicioMin: number;
  fimMin: number;
  agoraMin?: number | null;
}): AreaChuva[] {
  const { previsao } = opts;
  if (!previsao) return [];
  const notasPorCelula = new Map<string, number>();
  for (const p of opts.locais) {
    const c = celula(p, previsao.passo).chave;
    notasPorCelula.set(c, (notasPorCelula.get(c) ?? 0) + 1);
  }
  const areas: AreaChuva[] = [];
  for (const [chave, notas] of notasPorCelula) {
    const horas = previsao.celulas[chave];
    const limites = limitesDaChave(chave);
    if (!horas?.length || !limites) continue;
    let maxMmH = 0;
    let tempestade = false;
    let chovendoAgora = false;
    const comChuva: string[] = [];
    for (const h of horas) {
      const ini = minutosNoDia(h.hora, previsao.dia);
      const agora = opts.agoraMin != null && ini <= opts.agoraMin && opts.agoraMin < ini + 60;
      if (agora && (h.chuvaMmH >= LIMIARES_CHUVA.fraca || h.tempestade)) chovendoAgora = true;
      // só o horário de trabalho conta (a hora que começa antes do fim e termina depois do início)
      if (ini >= opts.fimMin || ini + 60 <= opts.inicioMin) continue;
      maxMmH = Math.max(maxMmH, h.chuvaMmH);
      tempestade ||= h.tempestade;
      if (h.chuvaMmH >= LIMIARES_CHUVA.fraca || h.tempestade) comChuva.push(h.hora.slice(11, 16));
    }
    const nivel = nivelDe(maxMmH, tempestade);
    if (!nivel && !chovendoAgora) continue;
    areas.push({
      chave,
      limites,
      nivel: nivel ?? "fraca",
      maxMmH,
      tempestade,
      horas: comChuva,
      chovendoAgora,
      notas,
    });
  }
  return areas;
}

/** "das 13:00 às 16:00" a partir das horas com chuva (contíguas ou não, resume início e fim). */
export function faixaHoras(horas: string[]): string {
  if (!horas.length) return "";
  const ord = [...horas].sort();
  const fimH = Number(ord[ord.length - 1]!.slice(0, 2)) + 1;
  return ord.length === 1 ? `às ${ord[0]}` : `das ${ord[0]} às ${String(fimH).padStart(2, "0")}:00`;
}
