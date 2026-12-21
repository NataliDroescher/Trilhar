/**
 * Clima: tipos compartilhados entre navegador e servidor.
 *
 * O motor consulta uma previsão hora a hora pré-carregada para o dia programado, por "célula"
 * (quadrado de ~0,1° ≈ 11 km). Visitas na mesma célula compartilham a previsão — é o que permite
 * cachear por área e hora e gastar poucas chamadas do provedor.
 */
import type { LatLng } from "@/lib/domain/types";

/** Condição prevista (ou observada) em uma hora. `hora` = "AAAA-MM-DDTHH:00" no fuso local. */
export interface CondicaoHoraria {
  hora: string;
  chuvaMmH: number;
  ventoKmh: number;
  rajadaKmh: number;
  tempestade: boolean;
  tempC: number;
  /** Código WMO do tempo (95, 96, 99 = trovoada). */
  codigo: number;
  /** Probabilidade de chuva na hora (%). Ausente = o provedor não informou. */
  probChuvaPct?: number | undefined;
}

/**
 * Provedor de previsão do tempo. Implementações devem aceitar vários locais por chamada
 * quando o serviço permitir (reduz o consumo de cota).
 */
export interface WeatherProvider {
  id: string;
  nome: string;
  /** Máximo de locais por requisição. */
  maxLocais: number;
  /**
   * Previsão hora a hora de cada local para o dia "AAAA-MM-DD" (fuso local), ou para o período
   * de `dia` até `diaFim` (inclusive) quando informado. Mesma ordem de `locais`.
   */
  previsaoHoraria(locais: LatLng[], dia: string, diaFim?: string): Promise<CondicaoHoraria[][]>;
}

/** Códigos WMO de trovoada (raios). */
export const CODIGOS_TEMPESTADE = new Set([95, 96, 99]);

/** Tamanho padrão da célula de cache, em graus (~11 km). */
export const CELULA_PADRAO = 0.1;

/** Célula que contém o ponto: chave estável e centro (usado para consultar o provedor). */
export function celula(p: LatLng, passo = CELULA_PADRAO): { chave: string; centro: LatLng } {
  const i = Math.floor(p.lat / passo);
  const j = Math.floor(p.lng / passo);
  const casas = Math.max(0, -Math.floor(Math.log10(passo)) + 1);
  const centro = {
    lat: +((i + 0.5) * passo).toFixed(casas + 1),
    lng: +((j + 0.5) * passo).toFixed(casas + 1),
  };
  return { chave: `${i}:${j}@${passo}`, centro };
}

/** Previsões do dia por célula. */
export interface PrevisaoDoDia {
  dia: string;
  provedor: string;
  passo: number;
  celulas: Record<string, CondicaoHoraria[]>;
  /** Quando foi obtida (ISO). */
  obtidaEm: string;
  aviso?: string | undefined;
}

/** Evidência do clima no momento da execução de uma nota. */
export interface EvidenciaClima {
  notaId: string;
  local: LatLng;
  /** Instante da execução (ISO local "AAAA-MM-DDTHH:MM" ou só a data). */
  instante: string;
  /** Hora exata (quando o instante tem horário) ou o pior caso do dia (quando só há a data). */
  tipo: "hora" | "dia";
  condicao: {
    chuvaMmH: number;
    ventoKmh: number;
    rajadaKmh: number;
    tempestade: boolean;
    tempMinC: number;
    tempMaxC: number;
  };
  fonte: string;
  registradaEm: string;
}
