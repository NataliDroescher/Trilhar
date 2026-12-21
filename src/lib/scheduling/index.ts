/**
 * Ponto de entrada do motor de programação.
 *
 *   programar({ paradas, equipes, fixas, cfg, dist })
 *     → { rotas, naoAtendidas, custos, alertas, conflitos, particao }
 *
 * 1. Divide as notas em regiões convexas, uma por equipe (regioes.ts). Rotas de equipes
 *    diferentes não se cruzam — regra rígida, acima do equilíbrio de carga e da distância.
 * 2. O perfil (cfg.perfilId + cfg.pesos) monta as rotas, cada nota só na equipe da sua região:
 *    - "prioridade" / "menor_roteiro": regras originais + restrições duras (solverLegado);
 *    - "otimizado": inserção por arrependimento + busca local com pesos (solverHeuristico).
 * 3. Validação final (semCruzamento.ts): desfaz auto-cruzamentos, repara contatos entre
 *    equipes e devolve em `conflitos` o que não deu para resolver (nunca em silêncio).
 */
import type { Configuracao, Equipe, Parada, Rotas } from "@/lib/domain/types";
import { aplicarOrdemEstrita } from "./ordemEstrita";
import { particionar, type ResultadoParticao } from "./regioes";
import {
  validarSemCruzamento,
  type AutoCruzamento,
  type ConflitoCruzamento,
} from "./semCruzamento";
import { aplicarSla, FAIXAS_SLA_PADRAO, slaAtivo } from "./sla";
import {
  aplicarExclusividade,
  donosPorTerritorio,
  equipesSemNota,
  exclusividadeAtiva,
  type ConflitoTerritorio,
} from "./territorio";
import type { DistanciaFn } from "@/lib/routing/distance";
import { criarContexto, type ClimaFn } from "./contexto";
import type { ViagemFn } from "./modelo";
import { solverLegado } from "./motor/legado";
import { solverHeuristico } from "./motor/otimizador";
import type { OpcoesSolver, ResultadoMotor, Solver } from "./motor/solver";
import { resolverPerfil, type Perfil } from "./perfis";

export interface EntradaProgramacao {
  paradas: Parada[];
  equipes: Equipe[];
  fixas: Record<string, Parada[]>;
  cfg: Configuracao;
  dist: DistanciaFn;
  viagem?: ViagemFn | undefined;
  clima?: ClimaFn | undefined;
  folgaViagem?: ((v: Parada) => number) | undefined;
  agora?: Date | undefined;
  /** 00:00 do dia programado (SLA dinâmico). Padrão: hoje. */
  dataPlano?: Date | undefined;
  /** Plano já combinado (equipe → visitas). Com ele, o perfil otimizado evita mudar atribuições. */
  planoAnterior?: Rotas | undefined;
  /** Deslocamento manual das fronteiras entre regiões (ver particionar). */
  ajustePesos?: Record<string, number> | undefined;
  /**
   * Cidades/bairros que já têm dono no dia (ex.: replanejamento: onde cada equipe já atendeu).
   * Chave = territorioDaVisita.
   */
  reservadosTerritorio?: ReadonlyMap<string, string> | undefined;
}

export interface ResultadoProgramacao extends ResultadoMotor {
  perfil: Perfil;
  tempoMs: number;
  /** Cruzamentos entre equipes que o reparo não resolveu: programação "com conflito". */
  conflitos: ConflitoCruzamento[];
  /** Rotas que ainda cruzam a si mesmas (aviso). */
  autoCruzamentos: AutoCruzamento[];
  /** Divisão em regiões usada (método, carga e alvo por equipe). */
  particao: Omit<ResultadoParticao, "regiao" | "semEquipe">;
  /** Equipe dona de cada cidade/bairro no dia (exclusividade). */
  donosTerritorio: Map<string, string>;
  /** Duas equipes travadas manualmente na mesma cidade/bairro (não desfeito; aviso). */
  conflitosTerritorio: ConflitoTerritorio[];
  /** Equipes ativas que ficaram sem nenhuma nota (aviso obrigatório). */
  equipesSemNota: { equipeId: string; nome: string; mensagem: string }[];
}

const SOLVERS: Record<Perfil["estrategia"], Solver> = {
  legado: solverLegado,
  otimizador: solverHeuristico,
};

export function programar(
  entrada: EntradaProgramacao,
  perfil: Perfil = resolverPerfil(entrada.cfg),
  opcoes?: OpcoesSolver,
): ResultadoProgramacao {
  const t0 = performance.now();
  const anterior = new Map<string, string>();
  for (const [eq, ids] of Object.entries(entrada.planoAnterior ?? {}))
    for (const id of ids) anterior.set(id, eq);
  const ctx = criarContexto(entrada.cfg, entrada.dist, {
    viagem: entrada.viagem,
    clima: entrada.clima,
    folgaViagem: entrada.folgaViagem,
    agora: entrada.agora,
    dataPlano: entrada.dataPlano,
    planoAnterior: anterior.size ? anterior : undefined,
  });
  // SLA dinâmico só no perfil otimizado: os perfis originais mantêm exatamente o comportamento antigo.
  const usarSla = perfil.estrategia === "otimizador" && slaAtivo(entrada.cfg);
  const faixas = entrada.cfg.faixasSla ?? FAIXAS_SLA_PADRAO;
  const sla = (ps: Parada[]) => (usarSla ? aplicarSla(ps, ctx.dataPlano, faixas) : ps);
  const fixas: Record<string, Parada[]> = {};
  for (const [eq, ps] of Object.entries(entrada.fixas)) fixas[eq] = sla(ps);
  // 1. Regiões convexas: cada nota só pode ir para a equipe da sua região.
  const visitas = sla(entrada.paradas);
  const part = particionar({
    visitas,
    equipes: entrada.equipes,
    fixas,
    cfg: entrada.cfg,
    dist: ctx.dist,
    ajustePesos: entrada.ajustePesos,
  });
  // 1b. Exclusividade de cidade/bairro: cada lugar fica inteiro com uma equipe só.
  const territorio = exclusividadeAtiva(entrada.cfg)
    ? donosPorTerritorio({
        visitas,
        regiao: part.regiao,
        fixas,
        equipes: entrada.equipes,
        cfg: entrada.cfg,
        reservados: entrada.reservadosTerritorio,
      })
    : { regiao: part.regiao, donos: new Map<string, string>(), bloqueadas: [] };
  ctx.regiao = territorio.regiao;
  const r = SOLVERS[perfil.estrategia].resolver(
    {
      visitas: visitas.filter((v) => territorio.regiao.has(v.id)),
      equipes: entrada.equipes,
      fixas,
      ctx,
      perfil,
    },
    opcoes,
  );
  const todas = new Map(
    [...entrada.paradas, ...Object.values(entrada.fixas).flat()].map((p) => [p.id, p]),
  );
  const travadas = new Set(
    Object.values(entrada.fixas)
      .flat()
      .map((p) => p.id),
  );
  let saida = {
    rotas: r.rotas,
    naoAtendidas: [...r.naoAtendidas, ...part.semEquipe, ...territorio.bloqueadas],
  };
  if (entrada.cfg.ordemEstritaPrioridade)
    saida = aplicarOrdemEstrita({
      ...saida,
      equipes: entrada.equipes,
      paradas: todas,
      travadas,
      ctx,
    });
  // 3. Validação final: rotas de equipes diferentes não podem se cruzar (regra rígida).
  const v = validarSemCruzamento({
    ...saida,
    equipes: entrada.equipes,
    paradas: todas,
    travadas,
    ctx,
  });
  // 4. Exclusividade conferida no resultado final (o reparo pode ter movido paradas).
  const ex = exclusividadeAtiva(entrada.cfg)
    ? aplicarExclusividade({
        rotas: v.rotas,
        naoAtendidas: v.naoAtendidas,
        paradas: todas,
        travadas,
        cfg: entrada.cfg,
        reservados: entrada.reservadosTerritorio,
        nomes: new Map(entrada.equipes.map((e) => [e.id, e.nome])),
      })
    : { rotas: v.rotas, naoAtendidas: v.naoAtendidas, conflitos: [] };
  const { regiao: _r, semEquipe: _s, ...particao } = part;
  return {
    ...r,
    rotas: ex.rotas,
    naoAtendidas: ex.naoAtendidas,
    donosTerritorio: territorio.donos,
    conflitosTerritorio: ex.conflitos,
    equipesSemNota: equipesSemNota(ex.rotas, entrada.equipes, ex.naoAtendidas),
    conflitos: v.conflitos,
    autoCruzamentos: v.autoCruzamentos,
    particao,
    perfil,
    tempoMs: performance.now() - t0,
  };
}

export { PERFIS, perfilPorId, resolverPerfil, type Perfil } from "./perfis";
export { OBJETIVOS } from "./objetivos";
export { descreverConflito, type ConflitoCruzamento } from "./semCruzamento";
export { territorioDaVisita, type ConflitoTerritorio } from "./territorio";
