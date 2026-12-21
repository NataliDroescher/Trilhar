/**
 * Tempo de viagem: tipos compartilhados entre navegador e servidor.
 *
 * O motor consulta uma matriz pré-carregada (km e minutos entre todos os pontos do dia).
 * A matriz vem de um TravelTimeProvider (linha reta, OpenRouteService ou OSRM) e é ajustada
 * depois por multiplicadores de horário, bloqueios, zonas de risco e folga de SLA (ajustes.ts).
 * Como os provedores gratuitos não têm trânsito em tempo real, o tempo-base não depende do
 * horário — por isso o cache é por par de pontos, e o horário entra só nos ajustes.
 */
import type { LatLng } from "@/lib/domain/types";

export type ProvedorViagemId = "linha_reta" | "ors" | "osrm";

export const NOMES_PROVEDOR: Record<ProvedorViagemId, string> = {
  linha_reta: "Linha reta × fator",
  ors: "OpenRouteService (gratuito)",
  osrm: "OSRM autohospedado",
};

/** Matriz quadrada: km[i][j] e min[i][j] de pontos[i] para pontos[j]. null = sem rota. */
export interface MatrizViagem {
  pontos: LatLng[];
  km: (number | null)[][];
  min: (number | null)[][];
}

/**
 * Provedor de tempo/distância. Implementações remotas recebem só os pares que faltam no cache
 * e devem respeitar os limites do serviço (tamanho da matriz, cota por minuto e por dia).
 */
export interface TravelTimeProvider {
  id: ProvedorViagemId;
  nome: string;
  /** Maior bloco quadrado (origens × destinos) por requisição. */
  blocoMaximo: number;
  /** Calcula a submatriz origens × destinos. */
  calcular(
    origens: LatLng[],
    destinos: LatLng[],
  ): Promise<{ km: (number | null)[][]; min: (number | null)[][] }>;
  /** Máximo de pontos por requisição de traçado (rota). */
  maxPontosRota?: number;
  /**
   * Traçado pelas ruas passando pelos pontos, na ordem (sequência de coordenadas).
   * `evitar` = polígonos (anéis [lng, lat] fechados) a contornar, quando o provedor aceita.
   */
  tracado?(pontos: LatLng[], evitar?: AnelLngLat[]): Promise<LatLng[]>;
  /** Rota a→b pelas ruas contornando os polígonos (desvio real de vias fechadas). */
  desvio?(a: LatLng, b: LatLng, evitar: AnelLngLat[]): Promise<{ km: number; min: number }>;
}

/** Anel fechado de um polígono, em [lng, lat] (GeoJSON). */
export type AnelLngLat = [number, number][];

/** Chave estável de um ponto (5 casas ≈ 1 m). */
export function chavePonto(p: LatLng): string {
  return `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
}

export function chavePar(provedor: string, a: LatLng, b: LatLng): string {
  return `${provedor}|${chavePonto(a)}|${chavePonto(b)}`;
}

/** Divide n índices em blocos de tamanho ≤ bloco. */
export function particionar(n: number, bloco: number): number[][] {
  const tamanho = Math.max(1, Math.floor(bloco));
  const blocos: number[][] = [];
  for (let i = 0; i < n; i += tamanho)
    blocos.push(Array.from({ length: Math.min(tamanho, n - i) }, (_, k) => i + k));
  return blocos;
}
