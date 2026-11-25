import type { Parada } from "@/lib/domain/types";
import type { Contexto, Recurso } from "../contexto";
import type { Violacao } from "../modelo";
import { custosRota, custosSolucao, type Custos, type CustosRota } from "../objetivos";
import {
  calcularLiberacao,
  verificarCompatibilidade,
  verificarDependencias,
  verificarRota,
} from "../restricoes";
import { simularRota, type RotaSimulada } from "../simulacao";

export interface AvaliacaoRota {
  visitas: Parada[];
  sim: RotaSimulada;
  custos: CustosRota;
  violacoes: Violacao[];
}

/**
 * Estado mutável de uma solução: rotas por equipe, visitas sem atribuição e caches
 * de simulação/custo. Compartilhado pelo otimizador e pelo adaptador legado.
 */
export class EstadoSolucao {
  readonly recursos: Recurso[];
  readonly porId = new Map<string, Recurso>();
  readonly rotas = new Map<string, AvaliacaoRota>();
  readonly naoAtribuidas = new Map<string, Parada>();
  /** visita travada → equipe obrigatória. */
  readonly travadas = new Map<string, string>();
  /** Todas as visitas que o motor conhece (programáveis). */
  readonly programaveis: Set<string>;
  readonly temDependencias: boolean;
  private compat = new Map<string, Violacao[]>();
  liberacao = new Map<string, number>();

  constructor(
    recursos: Recurso[],
    readonly ctx: Contexto,
    todas: Parada[],
  ) {
    this.recursos = recursos;
    for (const r of recursos) this.porId.set(r.id, r);
    this.programaveis = new Set(todas.map((v) => v.id));
    this.temDependencias = todas.some((v) => v.dependeDe?.some((d) => this.programaveis.has(d)));
    for (const r of recursos) this.rotas.set(r.id, this.avaliar(r, []));
  }

  /** Violações estáticas (cacheadas) da visita na equipe. */
  compatibilidade(v: Parada, r: Recurso): Violacao[] {
    const k = `${v.id}\u0000${r.id}`;
    let c = this.compat.get(k);
    if (!c) {
      c = verificarCompatibilidade(v, r, this.ctx);
      this.compat.set(k, c);
    }
    return c;
  }

  podeIr(v: Parada, r: Recurso): boolean {
    const t = this.travadas.get(v.id);
    if (t !== undefined && t !== r.id) return false;
    return this.compatibilidade(v, r).length === 0;
  }

  avaliar(r: Recurso, visitas: Parada[]): AvaliacaoRota {
    const sim = simularRota(
      r,
      visitas,
      this.ctx,
      this.temDependencias ? this.liberacao : undefined,
    );
    return {
      visitas,
      sim,
      custos: custosRota(sim, this.ctx.planoAnterior),
      violacoes: verificarRota(sim, this.ctx),
    };
  }

  rota(id: string): Parada[] {
    return this.rotas.get(id)?.visitas ?? [];
  }

  custos(
    substituir?: ReadonlyMap<string, AvaliacaoRota>,
    naoAtribuidas?: Iterable<Parada>,
  ): Custos {
    const lista: CustosRota[] = [];
    for (const r of this.recursos)
      lista.push((substituir?.get(r.id) ?? this.rotas.get(r.id)!).custos);
    return custosSolucao(
      lista,
      naoAtribuidas ?? this.naoAtribuidas.values(),
      this.ctx.planoAnterior,
    );
  }

  /** Aplica rotas novas. Com dependências, re-simula até estabilizar e devolve as violações de precedência. */
  aplicar(novas: ReadonlyMap<string, AvaliacaoRota>): Violacao[] {
    for (const [id, a] of novas) this.rotas.set(id, a);
    if (!this.temDependencias) return [];
    for (let i = 0; i < 4; i++) {
      const antes = this.liberacao;
      this.liberacao = calcularLiberacao([...this.rotas.values()].map((a) => a.sim));
      if (mesmoMapa(antes, this.liberacao)) break;
      for (const r of this.recursos) this.rotas.set(r.id, this.avaliar(r, this.rota(r.id)));
    }
    return verificarDependencias(
      [...this.rotas.values()].map((a) => a.sim),
      this.programaveis,
    );
  }

  /** Violações de todas as rotas (inclui dependências). */
  violacoes(): Violacao[] {
    const v: Violacao[] = [];
    for (const a of this.rotas.values()) v.push(...a.violacoes);
    if (this.temDependencias)
      v.push(
        ...verificarDependencias(
          [...this.rotas.values()].map((a) => a.sim),
          this.programaveis,
        ),
      );
    return v;
  }

  /** Copia rotas/liberação para desfazer um movimento rejeitado. */
  instantaneo(): {
    rotas: Map<string, AvaliacaoRota>;
    liberacao: Map<string, number>;
    nao: Map<string, Parada>;
  } {
    return {
      rotas: new Map(this.rotas),
      liberacao: new Map(this.liberacao),
      nao: new Map(this.naoAtribuidas),
    };
  }

  restaurar(s: ReturnType<EstadoSolucao["instantaneo"]>): void {
    this.rotas.clear();
    s.rotas.forEach((v, k) => this.rotas.set(k, v));
    this.liberacao = s.liberacao;
    this.naoAtribuidas.clear();
    s.nao.forEach((v, k) => this.naoAtribuidas.set(k, v));
  }
}

function mesmoMapa(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (Math.abs((b.get(k) ?? NaN) - v) > 1e-9) return false;
  return true;
}

export interface Insercao {
  recurso: Recurso;
  posicao: number;
  avaliacao: AvaliacaoRota;
}

/**
 * Melhores inserções viáveis da visita em cada equipe (uma por equipe), avaliando todas as posições.
 * `custo` recebe a avaliação candidata e devolve o custo a minimizar.
 */
export function melhoresInsercoes(
  estado: EstadoSolucao,
  v: Parada,
  custo: (a: AvaliacaoRota, r: Recurso) => number,
  recursos: Recurso[] = estado.recursos,
): (Insercao & { custo: number })[] {
  const res: (Insercao & { custo: number })[] = [];
  for (const r of recursos) {
    if (!estado.podeIr(v, r)) continue;
    const rota = estado.rota(r.id);
    let melhor: (Insercao & { custo: number }) | null = null;
    for (let pos = 0; pos <= rota.length; pos++) {
      const cand = [...rota.slice(0, pos), v, ...rota.slice(pos)];
      const a = estado.avaliar(r, cand);
      if (a.violacoes.length) continue;
      const c = custo(a, r);
      if (!melhor || c < melhor.custo - 1e-12)
        melhor = { recurso: r, posicao: pos, avaliacao: a, custo: c };
    }
    if (melhor) res.push(melhor);
  }
  return res.sort((a, b) => a.custo - b.custo);
}
