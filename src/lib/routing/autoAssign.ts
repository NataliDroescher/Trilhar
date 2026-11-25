import type { Configuracao, Equipe, LatLng, MotivoNaoAtendida, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import { compararDatas } from "@/lib/excel/buildDataset";
import type { DistanciaFn } from "./distance";
import { calcularMetricas, contarServicos, temViolacao } from "./metrics";
import { otimizarOrdem } from "./optimize";

export interface EntradaRoteirizacao {
  /** Paradas a distribuir (não travadas). */
  paradas: Parada[];
  /** Equipes que trabalham no dia. */
  equipes: Equipe[];
  /** Paradas travadas por equipe (permanecem na equipe). */
  fixas: Record<string, Parada[]>;
  cfg: Configuracao;
  dist: DistanciaFn;
  criterio?: "prioridade" | "menor_roteiro";
}

export interface ResultadoRoteirizacao {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
}

export function ordenarPorPrioridade(paradas: Parada[]): Parada[] {
  return [...paradas].sort(
    (a, b) => a.prioridade - b.prioridade || compararDatas(a.dataMaisAntiga, b.dataMaisAntiga) || a.id.localeCompare(b.id),
  );
}

/** K-means geográfico, com centros iniciais nas bases das equipes. */
export function clusterizar(
  paradas: Parada[],
  equipes: Equipe[],
  fixas: Record<string, Parada[]>,
  dist: DistanciaFn,
  iteracoes = 12,
): Record<string, LatLng> {
  const centros: Record<string, LatLng> = {};
  for (const e of equipes) centros[e.id] = { ...e.base };
  for (let it = 0; it < iteracoes; it++) {
    const grupos = new Map<string, Parada[]>();
    for (const e of equipes) grupos.set(e.id, [...(fixas[e.id] ?? [])]);
    for (const p of paradas) {
      let melhor = equipes[0]!.id;
      let melhorD = Infinity;
      for (const e of equipes) {
        const d = dist(p, centros[e.id] ?? e.base);
        if (d < melhorD) {
          melhorD = d;
          melhor = e.id;
        }
      }
      grupos.get(melhor)!.push(p);
    }
    let moveu = false;
    for (const e of equipes) {
      const g = grupos.get(e.id) ?? [];
      const anterior = centros[e.id] ?? e.base;
      // a base "puxa" o centro, para a equipe não se afastar demais de onde parte
      let wTot = Math.max(1, g.length * 0.3);
      let lat = e.base.lat * wTot;
      let lng = e.base.lng * wTot;
      for (const p of g) {
        const w = 1;
        lat += p.lat * w;
        lng += p.lng * w;
        wTot += w;
      }
      const novo = { lat: lat / wTot, lng: lng / wTot };
      if (Math.abs(novo.lat - anterior.lat) > 1e-7 || Math.abs(novo.lng - anterior.lng) > 1e-7) moveu = true;
      centros[e.id] = novo;
    }
    if (!moveu) break;
  }
  return centros;
}

interface Tentativa {
  ok: boolean;
  motivo?: MotivoNaoAtendida;
  rota?: Parada[];
}

/** Tenta inserir a parada na melhor posição da rota respeitando os limites da equipe. */
export function tentarInserir(
  equipe: Equipe,
  rota: Parada[],
  parada: Parada,
  cfg: Configuracao,
  dist: DistanciaFn,
): Tentativa {
  if (contarServicos(rota) + parada.notas.length > equipe.maxServicos) return { ok: false, motivo: "Limite de serviços" };
  let melhor: Parada[] | null = null;
  let melhorKm = Infinity;
  let falhaKm = false;
  let falhaJornada = false;
  for (let pos = 0; pos <= rota.length; pos++) {
    const cand = [...rota.slice(0, pos), parada, ...rota.slice(pos)];
    const m = calcularMetricas(equipe, cand, cfg, dist);
    if (m.violacoes.km) {
      falhaKm = true;
      continue;
    }
    if (m.violacoes.jornada) {
      falhaJornada = true;
      continue;
    }
    if (m.kmTotal < melhorKm) {
      melhorKm = m.kmTotal;
      melhor = cand;
    }
  }
  if (melhor) return { ok: true, rota: melhor };
  return { ok: false, motivo: falhaKm && !falhaJornada ? "Limite de KM" : falhaJornada ? "Jornada" : "Limite de KM" };
}

export function roteirizar(entrada: EntradaRoteirizacao): ResultadoRoteirizacao {
  const { equipes, fixas, cfg, dist } = entrada;
  const candidatas = ordenarPorPrioridade(entrada.paradas);
  if (!equipes.length) {
    return {
      rotas: {},
      naoAtendidas: candidatas.map((p) => ({ idEquipamento: p.id, motivo: "Sem equipe disponível" as const })),
    };
  }

  const centros = clusterizar(candidatas, equipes, fixas, dist);
  const rotas = new Map<string, Parada[]>();
  for (const e of equipes) rotas.set(e.id, [...(fixas[e.id] ?? [])]);
  const rotaDe = (id: string) => rotas.get(id) ?? [];

  const ordemEquipes = (p: Parada) =>
    [...equipes].sort((a, b) => dist(p, centros[a.id] ?? a.base) - dist(p, centros[b.id] ?? b.base));

  const pendentes: { parada: Parada; motivo: MotivoNaoAtendida }[] = [];
  const menorRoteiro = entrada.criterio === "menor_roteiro";
  const ordemDistribuicao = menorRoteiro ? (() => {
    const grupos = new Map(equipes.map((e) => [e.id, [] as Parada[]]));
    for (const p of candidatas) {
      const e = ordemEquipes(p)[0]!;
      grupos.get(e.id)!.push(p);
    }
    return equipes.flatMap((e) => grupos.get(e.id)!.sort((a, b) => a.prioridade - b.prioridade || compararDatas(a.dataMaisAntiga, b.dataMaisAntiga) || a.id.localeCompare(b.id)));
  })() : candidatas;
  for (const p of ordemDistribuicao) {
    let motivo: MotivoNaoAtendida | null = null;
    let inserida = false;
    for (const e of ordemEquipes(p)) {
      const t = tentarInserir(e, rotaDe(e.id), p, cfg, dist);
      if (t.ok && t.rota) {
        rotas.set(e.id, t.rota);
        inserida = true;
        break;
      }
      motivo ??= t.motivo ?? "Limite de KM";
    }
    if (!inserida) pendentes.push({ parada: p, motivo: motivo ?? "Sem equipe disponível" });
  }

  // Otimiza a ordem de cada equipe (vizinho mais próximo + 2-opt) mantendo os limites.
  for (const e of equipes) {
    const otimizada = otimizarOrdem(e.base, rotaDe(e.id), dist, cfg.retornarBase, menorRoteiro);
    const m = calcularMetricas(e, otimizada, cfg, dist);
    const mAtual = calcularMetricas(e, rotaDe(e.id), cfg, dist);
    if (!temViolacao(m) || temViolacao(mAtual)) rotas.set(e.id, otimizada);
  }

  // Segunda passada: a otimização pode ter liberado KM/tempo.
  const naoAtendidas: NaoAtendida[] = [];
  for (const { parada, motivo } of pendentes) {
    let inserida = false;
    for (const e of ordemEquipes(parada)) {
      const t = tentarInserir(e, rotaDe(e.id), parada, cfg, dist);
      if (t.ok && t.rota) {
        rotas.set(e.id, t.rota);
        inserida = true;
        break;
      }
    }
    if (!inserida) naoAtendidas.push({ idEquipamento: parada.id, motivo });
  }

  const resultado: Rotas = {};
  for (const e of equipes) resultado[e.id] = rotaDe(e.id).map((p) => p.id);
  return { rotas: resultado, naoAtendidas };
}
