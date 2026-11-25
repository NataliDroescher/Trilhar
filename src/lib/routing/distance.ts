import type { LatLng } from "@/lib/domain/types";

/** Função de distância em km entre dois pontos. */
export type DistanciaFn = (a: LatLng, b: LatLng) => number;

/**
 * Provedor de distâncias. Hoje usamos linha reta (Haversine) × fator de correção.
 * Para usar rotas reais (OSRM) no futuro, crie um provedor que pré-carrega uma
 * matriz de distâncias (endpoint /table do OSRM) e devolve `distanciaKm` por consulta
 * nessa matriz — as funções de roteirização não precisam mudar.
 */
export interface ProvedorDistancia {
  nome: string;
  distanciaKm: DistanciaFn;
}

const R_TERRA_KM = 6371.0088;

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (g: number) => (g * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_TERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function provedorLinhaReta(fatorCorrecao: number): ProvedorDistancia {
  const fator = fatorCorrecao > 0 ? fatorCorrecao : 1;
  return {
    nome: `Linha reta × ${fator.toLocaleString("pt-BR")}`,
    distanciaKm: (a, b) => haversineKm(a, b) * fator,
  };
}
