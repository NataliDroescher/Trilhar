/** Tipos de domínio do Roteirizador de Notas. */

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

/** Um ponto de parada = um equipamento com todas as suas notas pendentes válidas. */
export interface Parada extends LatLng {
  id: string; // ID_Equipamento
  descricao: string;
  endereco: string;
  notas: Nota[];
  prioridade: number; // maior prioridade (menor número) entre as notas
  tempoMin: number; // soma dos tempos de solução
  dataMaisAntiga: Date | null;
}

export interface EquipeFonte {
  id: string;
  nome: string;
  base: LatLng;
  jornadaHoras: number;
}

export interface Equipe extends EquipeFonte {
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
}

export const CONFIG_PADRAO: Configuracao = {
  fatorCorrecao: 1.3,
  velocidadeKmh: 30,
  horaInicio: "08:00",
  retornarBase: false,
};

export type MotivoNaoAtendida = "Limite de KM" | "Limite de serviços" | "Jornada" | "Sem equipe disponível";

export interface NaoAtendida {
  idEquipamento: string;
  motivo: MotivoNaoAtendida;
}

/** Rota de uma equipe: lista ordenada de IDs de equipamento. */
export type Rotas = Record<string, string[]>;
