import {
  raioEfetivoKm,
  type Configuracao,
  type Equipe,
  type MotivoNaoAtendida,
  type NaoAtendida,
  type Parada,
  type Rotas,
} from "@/lib/domain/types";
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
  /**
   * Região de cada nota (nota → equipe), vinda da divisão em regiões convexas
   * (src/lib/scheduling/regioes.ts). Com ela, a nota só pode ir para a dona da região.
   */
  regiao?: ReadonlyMap<string, string> | undefined;
}

export interface ResultadoRoteirizacao {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
}

export function ordenarPorPrioridade(paradas: Parada[]): Parada[] {
  return [...paradas].sort(
    (a, b) =>
      a.prioridade - b.prioridade ||
      compararDatas(a.dataMaisAntiga, b.dataMaisAntiga) ||
      a.id.localeCompare(b.id),
  );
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
  if (contarServicos(rota) + parada.notas.length > equipe.maxServicos)
    return { ok: false, motivo: "Limite de serviços" };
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
  return {
    ok: false,
    motivo: falhaKm && !falhaJornada ? "Limite de KM" : falhaJornada ? "Jornada" : "Limite de KM",
  };
}

/**
 * Distribuição das regras originais ("prioridade" e "menor roteiro"):
 * 1. as notas entram por prioridade (P1 primeiro) — a prioridade decide quem entra quando falta
 *    capacidade;
 * 2. com `regiao` (o normal), a nota só pode ir para a equipe dona da região convexa em que
 *    ela está — é o que garante rotas sem cruzamento; se essa equipe não comporta (jornada,
 *    serviços, KM), a nota fica pendente com o motivo. Sem `regiao`, vai para a base mais
 *    próxima que comporte. Sempre dentro do raio máximo (cfg.raioMaxBaseKm / raio da equipe);
 * 3. a ordem de visita é o menor trajeto (sem zigue-zague por prioridade).
 */
export function roteirizar(entrada: EntradaRoteirizacao): ResultadoRoteirizacao {
  const { equipes, fixas, cfg, dist } = entrada;
  const candidatas = ordenarPorPrioridade(entrada.paradas);
  if (!equipes.length) {
    return {
      rotas: {},
      naoAtendidas: candidatas.map((p) => ({
        idEquipamento: p.id,
        motivo: "Sem equipe disponível" as const,
      })),
    };
  }

  const rotas = new Map<string, Parada[]>();
  for (const e of equipes) rotas.set(e.id, [...(fixas[e.id] ?? [])]);
  const rotaDe = (id: string) => rotas.get(id) ?? [];
  const raios = new Map(equipes.map((e) => [e.id, raioEfetivoKm(e, cfg)]));

  /** Equipes que podem receber a nota (da região dela e dentro do raio), da base mais próxima para a mais longe. */
  const elegiveis = (p: Parada) =>
    equipes
      .filter((e) => {
        const dona = entrada.regiao?.get(p.id);
        return dona === undefined || dona === e.id;
      })
      .map((e) => ({ e, d: dist(e.base, p) }))
      .filter(({ e, d }) => {
        const r = raios.get(e.id);
        return r === undefined || d <= r + 1e-9;
      })
      .sort((a, b) => a.d - b.d || a.e.id.localeCompare(b.e.id));

  const foraDoRaio = (p: Parada): NaoAtendida => {
    const [perto] = equipes.map((e) => ({ e, d: dist(e.base, p) })).sort((a, b) => a.d - b.d);
    const r = perto ? raios.get(perto.e.id) : undefined;
    return {
      idEquipamento: p.id,
      motivo: "Fora do raio de todas as equipes",
      detalhes: perto
        ? [
            `Base mais próxima: ${perto.e.nome} a ${perto.d.toFixed(1)} km${r !== undefined ? ` (máximo ${r} km)` : ""}`,
          ]
        : [],
    };
  };

  const tentarEquipes = (
    p: Parada,
  ): { ok: true } | { ok: false; motivo: MotivoNaoAtendida; detalhes: string[] } => {
    const detalhes: string[] = [];
    let motivo: MotivoNaoAtendida | null = null;
    for (const { e, d } of elegiveis(p)) {
      const t = tentarInserir(e, rotaDe(e.id), p, cfg, dist);
      if (t.ok && t.rota) {
        rotas.set(e.id, t.rota);
        return { ok: true };
      }
      motivo ??= t.motivo ?? "Limite de KM";
      detalhes.push(`${e.nome} (base a ${d.toFixed(1)} km): ${t.motivo ?? "Limite de KM"}`);
    }
    return { ok: false, motivo: motivo ?? "Sem equipe disponível", detalhes };
  };

  const naoAtendidas: NaoAtendida[] = [];
  const pendentes: Parada[] = [];
  // "Menor roteiro": as notas mais perto de uma base entram primeiro; a prioridade desempata.
  const ordem =
    entrada.criterio === "menor_roteiro"
      ? candidatas
          .map((p, i) => ({ p, i, d: elegiveis(p)[0]?.d ?? Infinity }))
          .sort((a, b) => a.d - b.d || a.i - b.i)
          .map((x) => x.p)
      : candidatas;
  for (const p of ordem) {
    if (!elegiveis(p).length) {
      naoAtendidas.push(foraDoRaio(p));
      continue;
    }
    if (!tentarEquipes(p).ok) pendentes.push(p);
  }

  // Ordem de visita: menor trajeto (vizinho mais próximo + 2-opt), mantendo os limites.
  for (const e of equipes) {
    const otimizada = otimizarOrdem(e.base, rotaDe(e.id), dist, cfg.retornarBase, false);
    const m = calcularMetricas(e, otimizada, cfg, dist);
    const mAtual = calcularMetricas(e, rotaDe(e.id), cfg, dist);
    if (!temViolacao(m) || temViolacao(mAtual)) rotas.set(e.id, otimizada);
  }

  // Segunda passada: a otimização pode ter liberado KM/tempo.
  for (const p of pendentes) {
    const t = tentarEquipes(p);
    // Motivo da equipe mais próxima; o detalhe lista cada equipe do raio e por que não comportou.
    if (!t.ok) naoAtendidas.push({ idEquipamento: p.id, motivo: t.motivo, detalhes: t.detalhes });
  }

  const resultado: Rotas = {};
  for (const e of equipes) resultado[e.id] = rotaDe(e.id).map((p) => p.id);
  return { rotas: resultado, naoAtendidas };
}
