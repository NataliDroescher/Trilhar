import type { Configuracao, Equipe, Nota, Parada } from "@/lib/domain/types";
import { provedorLinhaReta } from "@/lib/routing/distance";
import { criarContexto, criarRecurso } from "@/lib/scheduling/contexto";

export const cfgTeste: Configuracao = {
  fatorCorrecao: 1,
  velocidadeKmh: 30,
  horaInicio: "08:00",
  retornarBase: false,
};
export const distTeste = provedorLinhaReta(1).distanciaKm;
export const ctxTeste = (cfg: Partial<Configuracao> = {}) =>
  criarContexto({ ...cfgTeste, ...cfg }, distTeste, { agora: new Date(2026, 10, 25, 7) });

/** ~1,11 km por 0,01 grau de latitude; a 30 km/h, 0,01 grau ≈ 2,2 min. */
export function parada(
  id: string,
  lat: number,
  lng = 0,
  over: Omit<Partial<Parada>, "notas"> & { nota?: Partial<Nota>; qtdNotas?: number } = {},
): Parada {
  const { nota, qtdNotas: qtd = 1, ...resto } = over;
  const prioridade = resto.prioridade ?? 4;
  const tempoMin = resto.tempoMin ?? 30;
  return {
    id,
    descricao: id,
    endereco: "",
    lat,
    lng,
    prioridade,
    tempoMin,
    dataMaisAntiga: null,
    notas: Array.from({ length: qtd }, (_, i) => ({
      id: `${id}-N${i}`,
      idEquipamento: id,
      tipoServico: "X",
      dataAbertura: null,
      status: "Pendente",
      prioridade,
      prazoDias: null,
      tempoMin: tempoMin / qtd,
      ...nota,
    })),
    ...resto,
  };
}

export function equipe(id: string, lat = 0, lng = 0, over: Partial<Equipe> = {}): Equipe {
  return {
    id,
    nome: id,
    base: { lat, lng },
    jornadaHoras: 8,
    ativa: true,
    maxServicos: 10,
    kmMax: 100,
    cor: 1,
    manual: false,
    ...over,
  };
}

export const recurso = (e: Equipe, cfg: Partial<Configuracao> = {}) =>
  criarRecurso(e, { ...cfgTeste, ...cfg });

export const h = (hhmm: string) => {
  const [a, b] = hhmm.split(":").map(Number);
  return a! * 60 + b!;
};
