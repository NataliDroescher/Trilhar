import type { LatLng, Parada } from "@/lib/domain/types";
import { multiplicadorDuracao, type Contexto, type Recurso } from "./contexto";
import type { Viagem } from "./modelo";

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
    const duracao = v.tempoMin * multiplicadorDuracao(v, recurso, cfg);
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
    const viagem = folga ? { ...base, min: base.min + folga, ajustes: [...(base.ajustes ?? []), `Folga de SLA (+${folga} min)`] } : base;
    km += viagem.km;
    deslocamento += viagem.min;
    relogio += viagem.min;
    const chegada = relogio;
    const minimo = Math.max(v.janela?.inicioMin ?? -Infinity, liberacao?.get(v.id) ?? -Infinity);
    if (minimo > relogio) {
      espera += minimo - relogio;
      relogio = minimo;
    }
    const inicio = relogio;
    relogio += duracao;
    servico += duracao;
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
  const trabalho = deslocamento + servico + espera;
  return {
    recurso,
    passos,
    km,
    deslocamentoMin: deslocamento,
    servicoMin: servico,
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
