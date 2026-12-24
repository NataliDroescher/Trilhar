/** Tipos de domínio do Trilhar. */
import type { Intervalo, JanelaTempo, RequisitosServico } from "@/lib/scheduling/modelo";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Equipamento {
  id: string;
  descricao: string;
  endereco: string;
  lat: number;
  lng: number;
}

export interface Nota {
  id: string;
  idEquipamento: string;
  tipoServico: string;
  dataAbertura: Date | null;
  status: string;
  prioridade: number;
  prazoDias: number | null;
  tempoMin: number;
  /** Requisitos do tipo de serviço (habilidades, materiais, clima, sincronismo). */
  requisitos?: RequisitosServico;
  /** Janela obrigatória (horário combinado / acesso ao local). */
  janela?: JanelaTempo;
  /** Horário preferido pelo cliente (objetivo suave). */
  preferencia?: JanelaTempo;
  /** IDs de notas que precisam terminar antes desta começar. */
  dependeDe?: string[];
  /** Prazo explícito da nota; se ausente, dataAbertura + prazoDias. */
  dataLimite?: Date | null;
  /** Prioridade considerando o prazo restante (SLA dinâmico); calculada pelo motor. */
  prioridadeEfetiva?: number | undefined;
}

/** Nota já concluída/executada (vem da planilha de notas; não entra na roteirização). */
export interface NotaExecutada {
  id: string;
  idEquipamento: string;
  tipoServico: string;
  equipeExecucao: string; // ID ou nome da equipe informada na planilha ("" se ausente)
  dataExecucao: Date | null;
  descricao: string;
  endereco: string;
  lat: number | null;
  lng: number | null;
}

/**
 * Um ponto de parada (visita) = um equipamento com suas notas pendentes válidas.
 * Se as notas do mesmo equipamento tiverem janelas incompatíveis, o equipamento gera
 * mais de uma visita, com id `ID_Equipamento#2`, `#3`…; `idEquipamento` aponta o equipamento.
 */
export interface Parada extends LatLng {
  id: string; // ID_Equipamento (ou ID_Equipamento#n quando dividida)
  idEquipamento?: string; // ausente = igual ao id
  descricao: string;
  endereco: string;
  notas: Nota[];
  prioridade: number; // maior prioridade (menor número) entre as notas
  tempoMin: number; // soma dos tempos de solução
  dataMaisAntiga: Date | null;
  /** Requisitos combinados das notas (união das habilidades, soma dos materiais, clima mais restritivo). */
  requisitos?: RequisitosServico;
  /** Interseção das janelas das notas. */
  janela?: JanelaTempo;
  preferencia?: JanelaTempo;
  /** IDs de visitas que precisam terminar antes. */
  dependeDe?: string[];
  /** Prazo (SLA) mais próximo entre as notas. */
  prazo?: Date | null;
  /** Menor prioridade efetiva entre as notas (SLA dinâmico); calculada pelo motor. */
  prioridadeEfetiva?: number | undefined;
  /** Município do equipamento (pela coordenada, malha do IBGE). */
  cidade?: Localidade | undefined;
  /** Bairro do equipamento (malha de bairros do IBGE ou OpenStreetMap). */
  bairro?: Localidade | undefined;
}

/** Município ou bairro: código (IBGE quando houver) e nome. */
export interface Localidade {
  codigo: string;
  nome: string;
}

export interface EquipeFonte {
  id: string;
  nome: string;
  base: LatLng;
  jornadaHoras: number;
  /** Código da habilidade → nível 1..5. */
  habilidades?: Record<string, number> | undefined;
  /** "HH:MM"; se ausente usa o horário de início da configuração. */
  inicioJornada?: string | undefined;
  almoco?: Intervalo | undefined;
  /** Minutos de hora extra permitidos (0 = não permite). */
  horaExtraMaxMin?: number | undefined;
  raioMaxKm?: number | undefined;
  /** Estoque de materiais. Ausente = estoque não controlado (não restringe). */
  estoque?: Record<string, number> | undefined;
  maxServicos?: number | undefined;
  kmMax?: number | undefined;
  /** Região (ex.: DRF, DRM) e divisão: só para visualização, não entram na roteirização. */
  regiao?: string | undefined;
  divisao?: string | undefined;
}

export interface Equipe extends EquipeFonte {
  /** Restrições editadas na tela: a planilha não as sobrescreve ao recarregar. */
  restricoesManuais?: boolean | undefined;
  ativa: boolean;
  maxServicos: number;
  kmMax: number;
  cor: number; // índice 1..8 da paleta --team-N
  manual: boolean;
}

export interface Configuracao {
  fatorCorrecao: number;
  velocidadeKmh: number;
  horaInicio: string; // "08:00"
  retornarBase: boolean;
  /** Perfil de programação (ver src/lib/scheduling/perfis.ts). */
  perfilId?: string;
  /** Pesos personalizados do perfil "otimizado" (sobrescrevem os padrões). */
  pesos?: Partial<Record<string, number>>;
  /** Multiplicador da duração do serviço por nível de proficiência da equipe (ex.: {1: 1.3, 3: 1, 5: 0.85}). */
  multiplicadorNivel?: Record<number, number>;
  /** O que fazer com nota sensível ao clima quando não há previsão disponível. */
  climaSemPrevisao?: "permitir" | "bloquear";
  /** SLA dinâmico: prioridade efetiva pelo prazo restante (perfil otimizado). Padrão: ligado. */
  slaDinamico?: boolean;
  /** Faixas de bônus do SLA (folga em dias → bônus). Ausente = FAIXAS_SLA_PADRAO. */
  faixasSla?: { ateDias: number; bonus: number }[];
  /** Ordem estrita: na rota, todas as P1 antes das P2, etc. (respeitando jornada e demais restrições). */
  ordemEstritaPrioridade?: boolean;
  /** % da jornada reservada para urgências (não ocupada pelo planejamento). Padrão 0. */
  reservaUrgenciaPct?: number;
  /** Provedor de tempo de viagem: linha_reta | ors | osrm. */
  provedorViagem?: "linha_reta" | "ors" | "osrm";
  /**
   * Tempo para montar a cena (sinalização, aterramento, acesso), somado UMA vez por visita ao
   * equipamento, não importa quantas notas ele tenha. Ausente/0 = sem preparo.
   */
  tempoPreparoMin?: number;
  /**
   * @deprecated Rotas de equipes diferentes nunca se cruzam (regra rígida, sempre ligada).
   * Mantido só para ler configurações antigas salvas no navegador.
   */
  evitarCruzamentos?: boolean;
  /**
   * Critério de equilíbrio de carga ao dividir as notas em regiões (uma por equipe):
   * quantidade de notas, tempo estimado (serviço + preparo) ou distância até a base.
   * Padrão: "tempo".
   */
  criterioCarga?: "notas" | "tempo" | "distancia";
  /** Desvio de carga aceito entre as regiões, em % do alvo de cada equipe. Padrão 15. */
  toleranciaCargaPct?: number;
  /** Máximo de tentativas de reparo de cruzamentos (linha reta e ruas). Padrão 50. */
  maxIteracoesReparo?: number;
  /**
   * Distância máxima (km, só ida) da base da equipe até o equipamento. Por estrada quando há
   * matriz de rotas; senão linha reta × fator de correção. Além disso a equipe não recebe a
   * nota. 0/ausente = sem limite. O raio da planilha (por equipe) vale se for menor.
   */
  raioMaxBaseKm?: number;
  /**
   * Exclusividade de cidade/bairro no dia: duas equipes nunca atendem a mesma cidade (ou o
   * mesmo bairro, nas cidades divididas por bairro). Padrão: ligada.
   */
  exclusividadeTerritorio?: boolean;
  /**
   * Cidades (código IBGE ou nome) em que a exclusividade é por bairro em vez de cidade inteira:
   * equipes diferentes podem atender a cidade, mas nunca o mesmo bairro.
   */
  cidadesPorBairro?: string[];
  /** Limiares do alerta de chuva intensa (ver src/lib/weather/regras.ts). */
  alertaChuva?: {
    atencaoMmH: number;
    atencaoProbPct: number;
    alertaMmH: number;
    alertaMmDia: number;
  };
}

/** Raio efetivo da equipe: o menor entre o da planilha e o geral da configuração (undefined = sem limite). */
export function raioEfetivoKm(
  equipe: Pick<EquipeFonte, "raioMaxKm">,
  cfg: Pick<Configuracao, "raioMaxBaseKm">,
): number | undefined {
  const lim = [equipe.raioMaxKm, cfg.raioMaxBaseKm].filter(
    (x): x is number => typeof x === "number" && Number.isFinite(x) && x > 0,
  );
  return lim.length ? Math.min(...lim) : undefined;
}

export const CONFIG_PADRAO: Configuracao = {
  fatorCorrecao: 1.3,
  velocidadeKmh: 30,
  horaInicio: "08:00",
  retornarBase: false,
  perfilId: "prioridade",
  climaSemPrevisao: "permitir",
  tempoPreparoMin: 20,
  raioMaxBaseKm: 90,
  criterioCarga: "tempo",
  toleranciaCargaPct: 15,
  maxIteracoesReparo: 50,
};

export type MotivoNaoAtendida =
  | "Limite de KM"
  | "Limite de serviços"
  | "Jornada"
  | "Sem equipe disponível"
  | "Habilidade/certificação"
  | "Janela de horário"
  | "Intervalo (almoço)"
  | "Material indisponível"
  | "Restrição climática"
  | "Dependência pendente"
  | "Fora do raio da equipe"
  | "Exige mais de uma equipe"
  | "Acesso bloqueado"
  | "Cruzaria outra rota"
  | "Fora do raio de todas as equipes"
  | "Fora do raio da equipe da região"
  | "Cidade/bairro de outra equipe";

export interface NaoAtendida {
  idEquipamento: string; // id da visita
  motivo: MotivoNaoAtendida;
  /** Detalhe por equipe: por que cada uma não pôde receber a visita. */
  detalhes?: string[];
  /** Barrada pelo clima: próximo dia bom da previsão ("AAAA-MM-DD"); null = nenhum no horizonte. */
  remarcarPara?: string | null;
}

/** Rota de uma equipe: lista ordenada de IDs de equipamento. */
export type Rotas = Record<string, string[]>;
