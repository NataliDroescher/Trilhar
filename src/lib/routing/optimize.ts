import type { LatLng, Parada } from "@/lib/domain/types";
import type { DistanciaFn } from "./distance";

/**
 * Peso de urgência por prioridade: quanto cada km acumulado até a parada "custa" a mais.
 * Faz notas urgentes entrarem cedo na rota quando o desvio é pequeno, sem forçar
 * zigue-zagues longos.
 */
export function urgencia(prioridade: number): number {
  if (prioridade <= 1) return 0.25;
  if (prioridade === 2) return 0.12;
  if (prioridade === 3) return 0.04;
  return 0;
}

export function custoRota(base: LatLng, ordem: Parada[], dist: DistanciaFn, retornar: boolean, usarPrioridade = true): number {
  let atual: LatLng = base;
  let acumulado = 0;
  let penalidade = 0;
  for (const p of ordem) {
    acumulado += dist(atual, p);
    if (usarPrioridade) penalidade += urgencia(p.prioridade) * acumulado;
    atual = p;
  }
  if (retornar && ordem.length) acumulado += dist(atual, base);
  return acumulado + penalidade;
}

export function distanciaRota(base: LatLng, ordem: Parada[], dist: DistanciaFn, retornar: boolean): number {
  let atual: LatLng = base;
  let total = 0;
  for (const p of ordem) {
    total += dist(atual, p);
    atual = p;
  }
  if (retornar && ordem.length) total += dist(atual, base);
  return total;
}

/** Vizinho mais próximo ponderado pela prioridade (urgentes parecem "mais perto"). */
export function vizinhoMaisProximo(base: LatLng, paradas: Parada[], dist: DistanciaFn, usarPrioridade = true): Parada[] {
  const restantes = [...paradas];
  const ordem: Parada[] = [];
  let atual: LatLng = base;
  const peso = (p: number) => (p <= 1 ? 0.6 : p === 2 ? 0.8 : p === 3 ? 0.9 : 1);
  while (restantes.length) {
    let melhor = 0;
    let melhorValor = Infinity;
    for (let i = 0; i < restantes.length; i++) {
      const alvo = restantes[i]!;
      const v = dist(atual, alvo) * (usarPrioridade ? peso(alvo.prioridade) : 1);
      if (v < melhorValor) {
        melhorValor = v;
        melhor = i;
      }
    }
    const p = restantes.splice(melhor, 1)[0]!;
    ordem.push(p);
    atual = p;
  }
  return ordem;
}

/** Melhoria local: 2-opt (inverter trechos) + realocação de uma parada (or-opt). */
export function melhorar2opt(
  base: LatLng,
  ordemInicial: Parada[],
  dist: DistanciaFn,
  retornar: boolean,
  maxIter = 200,
  usarPrioridade = true,
): Parada[] {
  let ordem = [...ordemInicial];
  const n = ordem.length;
  if (n < 3) return ordem;
  let melhorCusto = custoRota(base, ordem, dist, retornar, usarPrioridade);
  for (let iter = 0; iter < maxIter; iter++) {
    let melhorou = false;
    for (let i = 0; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        const cand = [...ordem.slice(0, i), ...ordem.slice(i, k + 1).reverse(), ...ordem.slice(k + 1)];
        const c = custoRota(base, cand, dist, retornar, usarPrioridade);
        if (c < melhorCusto - 1e-9) {
          ordem = cand;
          melhorCusto = c;
          melhorou = true;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const cand = [...ordem];
        const p = cand.splice(i, 1)[0]!;
        cand.splice(j, 0, p);
        const c = custoRota(base, cand, dist, retornar, usarPrioridade);
        if (c < melhorCusto - 1e-9) {
          ordem = cand;
          melhorCusto = c;
          melhorou = true;
        }
      }
    }
    if (!melhorou) break;
  }
  return ordem;
}

export function otimizarOrdem(base: LatLng, paradas: Parada[], dist: DistanciaFn, retornar = false, usarPrioridade = true): Parada[] {
  if (paradas.length <= 1) return [...paradas];
  const inicial = vizinhoMaisProximo(base, paradas, dist, usarPrioridade);
  return melhorar2opt(base, inicial, dist, retornar, 200, usarPrioridade);
}
