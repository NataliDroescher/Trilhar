import type { LatLng } from "@/lib/domain/types";
import { haversineKm } from "@/lib/routing/distance";

/**
 * Área usada em bloqueios, lentidões, zonas de risco e multiplicadores regionais.
 * - círculo: centro + raio;
 * - polígono: vértices (fechado automaticamente);
 * - via: linha (sequência de pontos) com uma largura, para bloquear uma rua/estrada.
 */
export type Area =
  | { tipo: "circulo"; centro: LatLng; raioKm: number }
  | { tipo: "poligono"; pontos: LatLng[] }
  | { tipo: "via"; pontos: LatLng[]; larguraM: number };

function dentroPoligono(p: LatLng, poligono: LatLng[]): boolean {
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const a = poligono[i]!;
    const b = poligono[j]!;
    if (
      a.lat > p.lat !== b.lat > p.lat &&
      p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng
    )
      dentro = !dentro;
  }
  return dentro;
}

/** Distância (km) de um ponto a um segmento, em projeção local equiretangular (adequada a poucos km). */
export function distanciaPontoSegmentoKm(p: LatLng, a: LatLng, b: LatLng): number {
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 110.57;
  const ax = (a.lng - p.lng) * kx;
  const ay = (a.lat - p.lat) * ky;
  const bx = (b.lng - p.lng) * kx;
  const by = (b.lat - p.lat) * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export function pontoNaArea(p: LatLng, area: Area): boolean {
  switch (area.tipo) {
    case "circulo":
      return haversineKm(p, area.centro) <= area.raioKm;
    case "poligono":
      return area.pontos.length >= 3 && dentroPoligono(p, area.pontos);
    case "via": {
      const meia = area.larguraM / 2000;
      for (let i = 0; i < area.pontos.length - 1; i++)
        if (distanciaPontoSegmentoKm(p, area.pontos[i]!, area.pontos[i + 1]!) <= meia) return true;
      return area.pontos.length === 1 && haversineKm(p, area.pontos[0]!) <= meia;
    }
  }
}

/**
 * O trajeto a→b passa pela área? Sem a geometria real da rota, aproxima pelo segmento reto,
 * amostrado a cada ~200 m (no máximo 60 amostras). Limitação documentada no README.
 */
export function trajetoCruzaArea(a: LatLng, b: LatLng, area: Area): boolean {
  const km = haversineKm(a, b);
  const n = Math.min(60, Math.max(2, Math.ceil(km / 0.2)));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (pontoNaArea({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }, area))
      return true;
  }
  return false;
}
