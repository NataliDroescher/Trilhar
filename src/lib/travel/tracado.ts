/**
 * Traçado das rotas pelas ruas (para desenhar no mapa). A matriz só traz km/minutos; o
 * desenho precisa da geometria da rota, pedida por equipe ao provedor (directions/route).
 */
import type { LatLng } from "@/lib/domain/types";
import { haversineKm } from "@/lib/routing/distance";
import { chavePonto, type TravelTimeProvider } from "./tipos";

/** Chave de cache do traçado: provedor + sequência de pontos. */
export function chaveTracado(provedor: string, pontos: LatLng[]): string {
  return `${provedor}|${pontos.map(chavePonto).join(";")}`;
}

/**
 * Pede o traçado em partes quando a rota tem mais pontos que o limite por requisição
 * (cada parte começa no último ponto da anterior) e junta tudo.
 */
export async function tracarRota(
  provedor: TravelTimeProvider,
  pontos: LatLng[],
  antesDeCada?: () => Promise<void>,
): Promise<LatLng[]> {
  if (!provedor.tracado) throw new Error(`${provedor.nome} não fornece traçado de rota`);
  if (pontos.length < 2) return [...pontos];
  const max = Math.max(2, provedor.maxPontosRota ?? 50);
  const resultado: LatLng[] = [];
  for (let i = 0; i < pontos.length - 1; i += max - 1) {
    const parte = pontos.slice(i, i + max);
    await antesDeCada?.();
    const g = await provedor.tracado(parte);
    resultado.push(...(resultado.length ? g.slice(1) : g));
  }
  return resultado;
}

/**
 * Divide o traçado completo em trechos entre paradas consecutivas: para cada parada, o ponto
 * do traçado mais próximo dela, procurando sempre para frente. Devolve um trecho por perna.
 */
export function dividirEmTrechos(tracado: LatLng[], paradas: LatLng[]): LatLng[][] {
  if (paradas.length < 2 || tracado.length < 2) return [];
  const cortes: number[] = [0];
  let inicio = 0;
  for (let k = 1; k < paradas.length; k++) {
    const alvo = paradas[k]!;
    // a última parada termina no fim do traçado
    if (k === paradas.length - 1) {
      cortes.push(tracado.length - 1);
      break;
    }
    let melhor = inicio;
    let melhorD = Infinity;
    for (let i = inicio; i < tracado.length; i++) {
      const d = haversineKm(tracado[i]!, alvo);
      if (d < melhorD) {
        melhorD = d;
        melhor = i;
      }
    }
    cortes.push(melhor);
    inicio = melhor;
  }
  const trechos: LatLng[][] = [];
  for (let k = 0; k < cortes.length - 1; k++) {
    const t = tracado.slice(cortes[k]!, cortes[k + 1]! + 1);
    // garante que o trecho liga visualmente as duas paradas
    trechos.push([paradas[k]!, ...t, paradas[k + 1]!]);
  }
  return trechos;
}
