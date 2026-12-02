import type { LatLng, Parada } from "@/lib/domain/types";
import { preparoPorVisita } from "@/lib/routing/metrics";
import { multiplicadorDuracao, type Contexto, type Recurso } from "./contexto";
import type { Viagem } from "./modelo";
import { limitesUltrapassados } from "./restricoes/clima";

export interface PassoSimulado {
  visita: Parada;
  viagem: Viagem;
  partidaMin: number;
  chegadaMin: number;
  /** Início do serviço (após espera por janela/dependência). */
  inicioMin: number;
  fimMin: number;
  esperaMin: number;
  duracaoMin: number;
}

export interface RotaSimulada {
  recurso: Recurso;
  passos: PassoSimulado[];
  km: number;
  deslocamentoMin: number;
  servicoMin: number;
  /** Tempo de montar a cena (uma vez por visita). */
  preparoMin: number;
  esperaMin: number;
  retorno: Viagem | null;
  /** Início do almoço, ou null se não foi feito. */
  almocoInicioMin: number | null;
  /** O almoço era devido e não coube até o limite. */
  almocoPendente: boolean;
  fimMin: number;
  /** Tempo de trabalho (deslocamento + serviço + espera, sem o almoço). */
  trabalhoMin: number;
  horaExtraMin: number;
  servicos: number;
}

/**
 * Simula a linha do tempo de uma equipe percorrendo as visitas na ordem dada.
 * `liberacao` informa o horário mais cedo em que cada visita pode começar (dependências).
 *
 * Sem janelas, almoço, dependências e multiplicadores, o resultado é idêntico ao de
 * `calcularMetricas` (mesma ordem de somas), o que mantém os perfis legados estáveis.
 */
export function simularRota(
  recurso: Recurso,
  visitas: Parada[],
  ctx: Contexto,
  liberacao?: ReadonlyMap<string, number>,
): RotaSimulada {
  const { cfg } = ctx;
  const almoco = recurso.almoco;
  let atual: LatLng = recurso.equipe.base;
  let relogio = recurso.inicioMin;
  let km = 0;
  let deslocamento = 0;
  let servico = 0;
  let espera = 0;
  let preparo = 0;
  const preparoVisita = preparoPorVisita(cfg);
  let servicos = 0;
  let almocoInicio: number | null = null;
  let almocoPendente = false;
  const passos: PassoSimulado[] = [];

  const fazerAlmoco = () => {
    if (!almoco || almocoInicio !== null) return;
    const inicio = Math.max(relogio, almoco.inicioMin);
    if (inicio + almoco.duracaoMin > almoco.fimMin + 1e-9) almocoPendente = true;
    almocoInicio = inicio;
    relogio = inicio + almoco.duracaoMin;
  };

  for (const v of visitas) {
    // Na visita: monta a cena uma vez e executa todas as notas do equipamento.
    const servicoVisita = v.tempoMin * multiplicadorDuracao(v, recurso, cfg);
    const duracao = preparoVisita + servicoVisita;
    if (almoco && almocoInicio === null) {
      // Almoça antes de sair se já está no horário, ou se o próximo serviço passaria do limite.
      const previsto = ctx.viagem(atual, v, relogio);
      const fimPrevisto = Math.max(relogio + previsto.min, v.janela?.inicioMin ?? 0) + duracao;
      if (relogio >= almoco.inicioMin || fimPrevisto > almoco.fimMin - almoco.duracaoMin)
        fazerAlmoco();
    }
    const partida = relogio;
    const base = ctx.viagem(atual, v, partida);
    const folga = ctx.folgaViagem?.(v) ?? 0;
    const viagem = folga
      ? {
          ...base,
          min: base.min + folga,
          ajustes: [...(base.ajustes ?? []), `Folga de SLA (+${folga} min)`],
        }
      : base;
    km += viagem.km;
    deslocamento += viagem.min;
    relogio += viagem.min;
    const chegada = relogio;
    const minimo = Math.max(v.janela?.inicioMin ?? -Infinity, liberacao?.get(v.id) ?? -Infinity);
    if (minimo > relogio) {
      espera += minimo - relogio;
      relogio = minimo;
    }
    // Nota com limite climático: espera o primeiro horário em que a previsão respeita o limite
    // (dentro da janela, se houver). Sem previsão, não espera — a restrição CLIMA decide.
    if (v.requisitos?.clima && ctx.clima) {
      const bom = primeiroHorarioComClima(v, relogio, duracao, ctx);
      if (bom !== null && bom > relogio) {
        espera += bom - relogio;
        relogio = bom;
      }
    }
    const inicio = relogio;
    relogio += duracao;
    servico += servicoVisita;
    preparo += preparoVisita;
    servicos += v.notas.length;
    passos.push({
      visita: v,
      viagem,
      partidaMin: partida,
      chegadaMin: chegada,
      inicioMin: inicio,
      fimMin: relogio,
      esperaMin: inicio - chegada,
      duracaoMin: duracao,
    });
    atual = v;
  }
  // Jornada que termina depois da janela do almoço sem tê-lo feito: almoça no fim (ou fica pendente).
  if (almoco && almocoInicio === null && visitas.length && relogio > almoco.inicioMin)
    fazerAlmoco();

  let retorno: Viagem | null = null;
  if (cfg.retornarBase && visitas.length) {
    retorno = ctx.viagem(atual, recurso.equipe.base, relogio);
    km += retorno.km;
    deslocamento += retorno.min;
    relogio += retorno.min;
  }
  const trabalho = deslocamento + servico + preparo + espera;
  return {
    recurso,
    passos,
    km,
    deslocamentoMin: deslocamento,
    servicoMin: servico,
    preparoMin: preparo,
    esperaMin: espera,
    retorno,
    almocoInicioMin: almocoInicio,
    almocoPendente,
    fimMin: relogio,
    trabalhoMin: trabalho,
    horaExtraMin: Math.max(0, trabalho - recurso.jornadaMin),
    servicos,
  };
}

/** Passo da busca por horário com clima bom. */
const PASSO_CLIMA_MIN = 15;

/**
 * Primeiro início ≥ `desde` em que todas as horas previstas do serviço respeitam os limites
 * climáticos da visita. Procura até o fim da janela da visita (ou 16 h à frente).
 * Devolve null se não houver previsão ou se nenhum horário servir.
 */
export function primeiroHorarioComClima(
  v: Parada,
  desde: number,
  duracao: number,
  ctx: Contexto,
): number | null {
  const limites = v.requisitos?.clima;
  if (!limites || !ctx.clima) return null;
  const ate = v.janela
    ? v.janela.ateConclusao
      ? v.janela.fimMin - duracao
      : v.janela.fimMin
    : desde + 16 * 60;
  for (
    let t = desde;
    t <= ate + 1e-9;
    t =
      t === desde
        ? Math.ceil((desde + 1e-9) / PASSO_CLIMA_MIN) * PASSO_CLIMA_MIN
        : t + PASSO_CLIMA_MIN
  ) {
    const previsao = ctx.clima(v, t, t + duracao);
    if (!previsao) return null;
    if (previsao.every((c) => limitesUltrapassados(limites, c).length === 0)) return t;
  }
  return null;
}
