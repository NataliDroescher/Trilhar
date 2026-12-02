import type { LatLng } from "@/lib/domain/types";
import type { DistanciaFn } from "@/lib/routing/distance";
import type { ViagemFn } from "@/lib/scheduling/modelo";
import { chavePonto, type MatrizViagem } from "./tipos";

export interface ConsultaMatriz {
  viagem: ViagemFn;
  dist: DistanciaFn;
  /** Pares consultados que não estavam na matriz (usaram a estimativa em linha reta). */
  faltantes: () => number;
}

/**
 * Transforma uma matriz pré-carregada em funções síncronas para o motor.
 * Pares ausentes ou sem rota caem na estimativa `reserva` (linha reta × fator a velocidade média).
 */
export function consultarMatriz(matriz: MatrizViagem, reserva: ViagemFn): ConsultaMatriz {
  const indice = new Map<string, number>();
  matriz.pontos.forEach((p, i) => indice.set(chavePonto(p), i));
  // O motor consulta milhões de vezes os mesmos objetos (bases e paradas): guarda o índice de
  // cada objeto para não montar a chave de texto a cada consulta.
  const porObjeto = new WeakMap<LatLng, number | undefined>();
  const indiceDe = (p: LatLng) => {
    if (porObjeto.has(p)) return porObjeto.get(p);
    const i = indice.get(chavePonto(p));
    porObjeto.set(p, i);
    return i;
  };
  let faltantes = 0;
  const buscar = (a: LatLng, b: LatLng) => {
    const i = indiceDe(a);
    const j = indiceDe(b);
    if (i === undefined || j === undefined) return null;
    const km = matriz.km[i]?.[j];
    const min = matriz.min[i]?.[j];
    return km === null || km === undefined || min === null || min === undefined
      ? null
      : { km, min };
  };
  const viagem: ViagemFn = (a, b, partida) => {
    if (a === b) return { km: 0, min: 0 };
    const i = indiceDe(a);
    if (i !== undefined && i === indiceDe(b)) return { km: 0, min: 0 };
    if (i === undefined && chavePonto(a) === chavePonto(b)) return { km: 0, min: 0 };
    const r = buscar(a, b);
    if (r) return r;
    faltantes++;
    return reserva(a, b, partida);
  };
  return {
    viagem,
    dist: (a, b) => viagem(a, b, 0).km,
    faltantes: () => faltantes,
  };
}
