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

/**
 * Área como polígonos (anéis [lng, lat] fechados), no formato de `avoid_polygons` do
 * OpenRouteService: círculo vira um polígono de `lados` lados; via vira um retângulo por trecho.
 */
export function areaParaPoligonos(area: Area, lados = 16): [number, number][][] {
  const fechar = (pts: LatLng[]): [number, number][] => {
    const anel = pts.map((p) => [p.lng, p.lat] as [number, number]);
    if (anel.length) anel.push(anel[0]!);
    return anel;
  };
  switch (area.tipo) {
    case "poligono":
      return area.pontos.length >= 3 ? [fechar(area.pontos)] : [];
    case "circulo": {
      const kx = 111.32 * Math.cos((area.centro.lat * Math.PI) / 180);
      const pts: LatLng[] = [];
      for (let i = 0; i < lados; i++) {
        const t = (2 * Math.PI * i) / lados;
        pts.push({
          lat: area.centro.lat + (area.raioKm * Math.sin(t)) / 110.57,
          lng: area.centro.lng + (area.raioKm * Math.cos(t)) / kx,
        });
      }
      return [fechar(pts)];
    }
    case "via": {
      const meia = Math.max(5, area.larguraM / 2) / 1000;
      const r: [number, number][][] = [];
      for (let i = 0; i < area.pontos.length - 1; i++) {
        const a = area.pontos[i]!;
        const b = area.pontos[i + 1]!;
        const kx = 111.32 * Math.cos((a.lat * Math.PI) / 180);
        const dx = (b.lng - a.lng) * kx;
        const dy = (b.lat - a.lat) * 110.57;
        const len = Math.hypot(dx, dy) || 1;
        // normal unitária × meia largura, de volta para graus
        const nx = ((-dy / len) * meia) / kx;
        const ny = ((dx / len) * meia) / 110.57;
        r.push(
          fechar([
            { lat: a.lat + ny, lng: a.lng + nx },
            { lat: b.lat + ny, lng: b.lng + nx },
            { lat: b.lat - ny, lng: b.lng - nx },
            { lat: a.lat - ny, lng: a.lng - nx },
          ]),
        );
      }
      if (area.pontos.length === 1)
        return areaParaPoligonos({ tipo: "circulo", centro: area.pontos[0]!, raioKm: meia }, lados);
      return r;
    }
  }
}
