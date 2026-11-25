/**
 * Solver heurístico:
 * 1. construção por inserção com arrependimento (regret-2), por faixa de prioridade;
 * 2. busca local determinística: inserir pendentes, realocar, trocar entre equipes,
 *    2-opt dentro da rota e substituir nota de menor valor por pendente de maior valor.
 *
 * Toda solução intermediária respeita as restrições duras (verificadas em EstadoSolucao.avaliar).
 * A construção usa a soma ponderada; a busca local usa `compararCustos`, que respeita o modo
 * lexicográfico do perfil.
 */
import type { NaoAtendida, Parada, Rotas } from "@/lib/domain/types";
import { compararDatas } from "@/lib/excel/buildDataset";
import { criarRecurso, type Recurso } from "../contexto";
import { prioridadeDe } from "../sla";
import { valorVisita, type Custos, type CustosRota } from "../objetivos";
import { compararCustos, type Perfil } from "../perfis";
import { diagnosticarNaoAtendida } from "./diagnostico";
import { EstadoSolucao, melhoresInsercoes, type AvaliacaoRota } from "./estado";
import type { EntradaMotor, OpcoesSolver, ResultadoMotor, Solver } from "./solver";

const CHAVES_ROTA = [
  "deslocamento",
  "prioridade",
  "horaExtra",
  "preferenciaHorario",
  "superqualificacao",
  "estabilidade",
] as const;

export function custoRotaPonderado(c: CustosRota, perfil: Perfil): number {
  let s = 0;
  for (const o of perfil.objetivos)
    if ((CHAVES_ROTA as readonly string[]).includes(o.codigo))
      s += o.peso * c[o.codigo as (typeof CHAVES_ROTA)[number]];
  return s;
}

export function ordemPrioridade(a: Parada, b: Parada): number {
  return (
    prioridadeDe(a) - prioridadeDe(b) ||
    valorVisita(b) - valorVisita(a) ||
    compararDatas(a.dataMaisAntiga, b.dataMaisAntiga) ||
    a.id.localeCompare(b.id)
  );
}

/** Prepara o estado com as visitas travadas e todas as demais como não atribuídas. */
export function prepararEstado(e: EntradaMotor): EstadoSolucao {
  const recursos = e.equipes.map((eq) => criarRecurso(eq, e.ctx.cfg));
  const todas = [...e.visitas, ...Object.values(e.fixas).flat()];
  const estado = new EstadoSolucao(recursos, e.ctx, todas);
  const iniciais = new Map<string, AvaliacaoRota>();
  for (const r of recursos) {
    const fixas = e.fixas[r.id] ?? [];
    fixas.forEach((v) => estado.travadas.set(v.id, r.id));
    if (fixas.length) iniciais.set(r.id, estado.avaliar(r, fixas));
  }
  estado.aplicar(iniciais);
  for (const v of e.visitas) estado.naoAtribuidas.set(v.id, v);
  return estado;
}

/** Rotas que já violam (por causa de visitas travadas) só podem perder visitas ou ser reordenadas. */
function aceitavel(nova: AvaliacaoRota, antiga: AvaliacaoRota): boolean {
  if (!nova.violacoes.length) return true;
  return (
    nova.visitas.length <= antiga.visitas.length && nova.violacoes.length <= antiga.violacoes.length
  );
}

/** Construção por arrependimento: dentro de cada faixa de prioridade, insere primeiro quem tem menos alternativas boas. */
export function construir(estado: EstadoSolucao, perfil: Perfil): void {
  const custoDe = (a: AvaliacaoRota, r: Recurso) =>
    custoRotaPonderado(a.custos, perfil) -
    custoRotaPonderado(estado.rotas.get(r.id)!.custos, perfil);
  const pendentes = [...estado.naoAtribuidas.values()].sort(ordemPrioridade);
  const faixas = new Map<number, Parada[]>();
  for (const v of pendentes) {
    // faixas de meia prioridade (o SLA gera prioridades efetivas fracionárias)
    const f = Math.round(prioridadeDe(v) * 2) / 2;
    faixas.set(f, [...(faixas.get(f) ?? []), v]);
  }

  for (const faixa of [...faixas.keys()].sort((a, b) => a - b)) {
    let restantes = faixas.get(faixa)!;
    // cache: visita → inserções por equipe (recalculado só para a equipe alterada)
    const cache = new Map<string, Map<string, { custo: number; a: AvaliacaoRota }>>();
    const recalcular = (v: Parada, recursos: Recurso[]) => {
      const m = cache.get(v.id) ?? new Map();
      for (const r of recursos) m.delete(r.id);
      for (const ins of melhoresInsercoes(estado, v, custoDe, recursos))
        m.set(ins.recurso.id, { custo: ins.custo, a: ins.avaliacao });
      cache.set(v.id, m);
    };
    restantes.forEach((v) => recalcular(v, estado.recursos));
    while (restantes.length) {
      let escolhida: {
        v: Parada;
        r: string;
        a: AvaliacaoRota;
        regret: number;
        custo: number;
      } | null = null;
      for (const v of restantes) {
        const opcoes = [...(cache.get(v.id)?.entries() ?? [])].sort(
          (x, y) => x[1].custo - y[1].custo,
        );
        if (!opcoes.length) continue;
        const [rid, melhor] = opcoes[0]!;
        const regret = opcoes.length > 1 ? opcoes[1]![1].custo - melhor.custo : 1e9;
        if (
          !escolhida ||
          regret > escolhida.regret + 1e-9 ||
          (Math.abs(regret - escolhida.regret) <= 1e-9 && melhor.custo < escolhida.custo)
        )
          escolhida = { v, r: rid, a: melhor.a, regret, custo: melhor.custo };
      }
      if (!escolhida) break;
      const antes = estado.instantaneo();
      estado.naoAtribuidas.delete(escolhida.v.id);
      const dep = estado.aplicar(new Map([[escolhida.r, escolhida.a]]));
      if (dep.length) {
        // A inserção quebrou uma precedência: desfaz e descarta esta opção.
        estado.restaurar(antes);
        cache.get(escolhida.v.id)!.delete(escolhida.r);
        continue;
      }
      restantes = restantes.filter((v) => v !== escolhida!.v);
      const alterados = estado.temDependencias ? estado.recursos : [estado.porId.get(escolhida.r)!];
      restantes.forEach((v) => recalcular(v, alterados));
    }
  }
}

/** Busca local de primeira melhora. Devolve o número de movimentos aceitos. */
export function buscaLocal(
  estado: EstadoSolucao,
  perfil: Perfil,
  opcoes: OpcoesSolver = {},
): number {
  const maxIter = opcoes.maxIteracoes ?? 50;
  const limite = performance.now() + (opcoes.tempoMaxMs ?? 4000);
  let atual: Custos = estado.custos();
  let aceitos = 0;

  /** Tenta aplicar; mantém se melhora o custo e não quebra dependências. */
  const tentar = (
    novas: Map<string, AvaliacaoRota>,
    entra: Parada[] = [],
    sai: Parada[] = [],
  ): boolean => {
    for (const [id, a] of novas) if (!aceitavel(a, estado.rotas.get(id)!)) return false;
    const nao = new Map(estado.naoAtribuidas);
    entra.forEach((v) => nao.delete(v.id));
    sai.forEach((v) => nao.set(v.id, v));
    const custos = estado.custos(novas, nao.values());
    if (compararCustos(custos, atual, perfil) >= -1e-9) return false;
    const antes = estado.instantaneo();
    entra.forEach((v) => estado.naoAtribuidas.delete(v.id));
    sai.forEach((v) => estado.naoAtribuidas.set(v.id, v));
    if (estado.aplicar(novas).length) {
      estado.restaurar(antes);
      return false;
    }
    atual = estado.custos();
    aceitos++;
    return true;
  };
  const tempoOk = () => performance.now() < limite;

  const inserirPendentes = (): boolean => {
    let ok = false;
    for (const v of [...estado.naoAtribuidas.values()].sort(ordemPrioridade)) {
      const [melhor] = melhoresInsercoes(
        estado,
        v,
        (a, r) =>
          custoRotaPonderado(a.custos, perfil) -
          custoRotaPonderado(estado.rotas.get(r.id)!.custos, perfil),
      );
      if (melhor && tentar(new Map([[melhor.recurso.id, melhor.avaliacao]]), [v])) ok = true;
    }
    return ok;
  };

  const realocar = (): boolean => {
    let ok = false;
    for (const ra of estado.recursos) {
      for (let i = 0; i < estado.rota(ra.id).length && tempoOk(); i++) {
        const rotaA = estado.rota(ra.id);
        const v = rotaA[i]!;
        const semV = [...rotaA.slice(0, i), ...rotaA.slice(i + 1)];
        let movido = false;
        for (const rb of estado.recursos) {
          if (!estado.podeIr(v, rb)) continue;
          const destino = rb.id === ra.id ? semV : estado.rota(rb.id);
          for (let pos = 0; pos <= destino.length && !movido; pos++) {
            if (rb.id === ra.id && pos === i) continue;
            const cand = [...destino.slice(0, pos), v, ...destino.slice(pos)];
            const novas = new Map<string, AvaliacaoRota>();
            if (rb.id !== ra.id) novas.set(ra.id, estado.avaliar(ra, semV));
            novas.set(rb.id, estado.avaliar(rb, cand));
            if (tentar(novas)) movido = ok = true;
          }
          if (movido) break;
        }
      }
    }
    return ok;
  };

  const trocar = (): boolean => {
    let ok = false;
    const rs = estado.recursos;
    for (let x = 0; x < rs.length; x++)
      for (let y = x + 1; y < rs.length && tempoOk(); y++) {
        const ra = rs[x]!;
        const rb = rs[y]!;
        for (let i = 0; i < estado.rota(ra.id).length; i++)
          for (let j = 0; j < estado.rota(rb.id).length; j++) {
            const rotaA = estado.rota(ra.id);
            const rotaB = estado.rota(rb.id);
            const v = rotaA[i]!;
            const w = rotaB[j]!;
            if (!estado.podeIr(v, rb) || !estado.podeIr(w, ra)) continue;
            const novaA = [...rotaA];
            const novaB = [...rotaB];
            novaA[i] = w;
            novaB[j] = v;
            if (
              tentar(
                new Map([
                  [ra.id, estado.avaliar(ra, novaA)],
                  [rb.id, estado.avaliar(rb, novaB)],
                ]),
              )
            )
              ok = true;
          }
      }
    return ok;
  };

  const doisOpt = (): boolean => {
    let ok = false;
    for (const r of estado.recursos) {
      for (let i = 0; i < estado.rota(r.id).length - 1 && tempoOk(); i++)
        for (let k = i + 1; k < estado.rota(r.id).length; k++) {
          const rota = estado.rota(r.id);
          const cand = [
            ...rota.slice(0, i),
            ...rota.slice(i, k + 1).reverse(),
            ...rota.slice(k + 1),
          ];
          if (tentar(new Map([[r.id, estado.avaliar(r, cand)]]))) ok = true;
        }
    }
    return ok;
  };

  /** Troca uma visita de menor valor por uma pendente de maior valor (atende o mais prioritário). */
  const substituir = (): boolean => {
    let ok = false;
    for (const u of [...estado.naoAtribuidas.values()].sort(ordemPrioridade)) {
      if (!tempoOk()) break;
      const valorU = valorVisita(u);
      let feito = false;
      for (const r of estado.recursos) {
        if (feito || !estado.podeIr(u, r)) continue;
        const rota = estado.rota(r.id);
        for (let i = 0; i < rota.length && !feito; i++) {
          const w = rota[i]!;
          if (estado.travadas.has(w.id) || valorVisita(w) >= valorU) continue;
          const semW = [...rota.slice(0, i), ...rota.slice(i + 1)];
          for (let pos = 0; pos <= semW.length && !feito; pos++) {
            const cand = [...semW.slice(0, pos), u, ...semW.slice(pos)];
            if (tentar(new Map([[r.id, estado.avaliar(r, cand)]]), [u], [w])) feito = ok = true;
          }
        }
      }
    }
    return ok;
  };

  for (let it = 0; it < maxIter && tempoOk(); it++) {
    let melhorou = inserirPendentes();
    melhorou = realocar() || melhorou;
    melhorou = trocar() || melhorou;
    melhorou = doisOpt() || melhorou;
    melhorou = substituir() || melhorou;
    if (!melhorou) break;
  }
  return aceitos;
}

export function montarResultado(
  estado: EstadoSolucao,
  naoAtendidasIniciais: NaoAtendida[] = [],
): ResultadoMotor {
  const rotas: Rotas = {};
  for (const r of estado.recursos) rotas[r.id] = estado.rota(r.id).map((v) => v.id);
  const jaListadas = new Set(naoAtendidasIniciais.map((n) => n.idEquipamento));
  const novas = [...estado.naoAtribuidas.values()]
    .filter((v) => !jaListadas.has(v.id))
    .sort(ordemPrioridade)
    .map((v) => diagnosticarNaoAtendida(estado, v));
  return {
    rotas,
    naoAtendidas: [...naoAtendidasIniciais, ...novas],
    custos: estado.custos(),
    alertas: estado.violacoes(),
  };
}

export const solverHeuristico: Solver = {
  id: "heuristico",
  resolver(entrada, opcoes) {
    const estado = prepararEstado(entrada);
    construir(estado, entrada.perfil);
    buscaLocal(estado, entrada.perfil, opcoes);
    return montarResultado(estado);
  },
};
