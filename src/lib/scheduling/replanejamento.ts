/**
 * Replanejamento durante o dia (ex.: uma via fechou, a previsão mudou, entrou uma urgência).
 *
 * - O que já foi feito (ou está em andamento) às `agoraMin` fica como está: concluídas
 *   informadas em `concluidas`, ou, sem essa informação, as visitas cujo serviço já começou
 *   pela linha do tempo simulada.
 * - Cada equipe recomeça de onde está (última visita feita; base se ainda não saiu), no
 *   horário atual, com o que resta da jornada, dos serviços e dos km.
 * - As cidades/bairros em que cada equipe já atendeu continuam dela no dia (exclusividade).
 * - O restante (mais as notas ainda sem equipe) é programado de novo com a viagem atual —
 *   bloqueios novos e desvios reais entram aqui.
 */
import type { Configuracao, Equipe, NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import type { DistanciaFn } from "@/lib/routing/distance";
import { minParaHora } from "@/lib/routing/metrics";
import { programar, type ResultadoProgramacao } from "./index";
import { criarContexto, criarRecurso, type ClimaFn } from "./contexto";
import type { ViagemFn } from "./modelo";
import { simularRota } from "./simulacao";
import { reservasDoDia } from "./territorio";

export interface EntradaReplanejamento {
  rotas: Rotas;
  paradas: ReadonlyMap<string, Parada>;
  equipes: Equipe[];
  /** Minutos desde 00:00 do dia programado. */
  agoraMin: number;
  /** Visitas já concluídas (informadas pela equipe). Ausente = deduz pelo horário. */
  concluidas?: ReadonlySet<string> | undefined;
  /** Notas ainda sem equipe que devem ser tentadas de novo. */
  pendentes?: Parada[] | undefined;
  cfg: Configuracao;
  dist: DistanciaFn;
  viagem?: ViagemFn | undefined;
  clima?: ClimaFn | undefined;
  dataPlano?: Date | undefined;
}

export interface ResultadoReplanejamento {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  /** Visitas que já estavam feitas/em andamento e não mudaram. */
  feitas: Record<string, string[]>;
  /** Visitas que mudaram de equipe ou saíram da programação. */
  movidas: { visitaId: string; de: string; para: string | null }[];
  programacao: ResultadoProgramacao;
}

export function replanejarDia(e: EntradaReplanejamento): ResultadoReplanejamento {
  const ctx = criarContexto(e.cfg, e.dist, {
    viagem: e.viagem,
    clima: e.clima,
    dataPlano: e.dataPlano,
  });
  const feitas: Record<string, Parada[]> = {};
  const restantes: Parada[] = [];
  const anterior: Rotas = {};
  const derivadas: Equipe[] = [];
  for (const eq of e.equipes) {
    const visitas = (e.rotas[eq.id] ?? [])
      .map((id) => e.paradas.get(id))
      .filter((p): p is Parada => !!p);
    const recurso = criarRecurso(eq, e.cfg);
    const sim = simularRota(recurso, visitas, ctx);
    const feitasEq: Parada[] = [];
    let fim = recurso.inicioMin;
    let km = 0;
    for (const passo of sim.passos) {
      const pronta = e.concluidas
        ? e.concluidas.has(passo.visita.id)
        : passo.inicioMin < e.agoraMin;
      if (!pronta) break; // a ordem da rota é mantida: para na primeira não feita
      feitasEq.push(passo.visita);
      fim = passo.fimMin;
      km += passo.viagem.km;
    }
    feitas[eq.id] = feitasEq;
    const resto = visitas.slice(feitasEq.length);
    restantes.push(...resto);
    anterior[eq.id] = resto.map((v) => v.id);
    const inicio = Math.max(e.agoraMin, fim);
    const fimJornada = recurso.inicioMin + recurso.jornadaMin;
    const ultima = feitasEq[feitasEq.length - 1];
    derivadas.push({
      ...eq,
      base: ultima ? { lat: ultima.lat, lng: ultima.lng } : eq.base,
      inicioJornada: minParaHora(inicio),
      jornadaHoras: Math.max(0, (fimJornada - inicio) / 60),
      maxServicos: Math.max(0, eq.maxServicos - feitasEq.length),
      kmMax: Math.max(0, eq.kmMax - km),
    });
  }
  const jaVistas = new Set(restantes.map((p) => p.id));
  const livres = [...restantes, ...(e.pendentes ?? []).filter((p) => !jaVistas.has(p.id))];
  const r = programar({
    paradas: livres,
    equipes: derivadas,
    fixas: {},
    cfg: e.cfg,
    dist: e.dist,
    viagem: e.viagem,
    clima: e.clima,
    dataPlano: e.dataPlano,
    planoAnterior: anterior,
    reservadosTerritorio: reservasDoDia(feitas, e.cfg),
  });
  const rotas: Rotas = {};
  const destino = new Map<string, string>();
  for (const eq of e.equipes) {
    const novas = r.rotas[eq.id] ?? [];
    novas.forEach((id) => destino.set(id, eq.id));
    rotas[eq.id] = [...feitas[eq.id]!.map((p) => p.id), ...novas];
  }
  const movidas: ResultadoReplanejamento["movidas"] = [];
  for (const [eq, ids] of Object.entries(anterior))
    for (const id of ids) {
      const para = destino.get(id) ?? null;
      if (para !== eq) movidas.push({ visitaId: id, de: eq, para });
    }
  return {
    rotas,
    naoAtendidas: r.naoAtendidas,
    feitas: Object.fromEntries(Object.entries(feitas).map(([k, v]) => [k, v.map((p) => p.id)])),
    movidas,
    programacao: r,
  };
}
