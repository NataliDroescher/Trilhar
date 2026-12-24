/**
 * Programações salvas.
 *
 * Nesta fase o app roda na máquina do planejador, sem login: as programações ficam no
 * armazenamento do navegador (localStorage). O contrato `RepositorioProgramacoes` permite
 * trocar por um banco (ex.: um projeto Supabase próprio) sem mudar a interface.
 */
import type { Configuracao, Equipe, NaoAtendida, Rotas } from "@/lib/domain/types";
import type { Aprovacao } from "@/lib/despacho/aprovacao";
import { CONFIG_PADRAO } from "@/lib/domain/types";

export interface ProgramacaoResumo {
  id: string;
  nome: string;
  data_programacao: string;
  updated_at: string;
  resumo: { equipes?: number; paradas?: number; naoAtendidas?: number };
}

export interface ProgramacaoSalva {
  id: string | null;
  nome: string;
  data: string;
  cfg: Configuracao;
  equipes: Equipe[];
  rotas: Rotas;
  travadas: Record<string, boolean>;
  naoAtendidas: NaoAtendida[];
  /** Aprovação do planejador, se houver. */
  aprovacao?: Aprovacao | null | undefined;
}

export interface ProgramacaoCarregada {
  programacao: { id: string; nome: string; data: string };
  cfg: Configuracao;
  equipes: Equipe[];
  rotas: Rotas;
  travadas: Record<string, boolean>;
  naoAtendidas: NaoAtendida[];
  /** Aprovação do planejador, se houver. */
  aprovacao?: Aprovacao | null | undefined;
}

export interface RepositorioProgramacoes {
  salvar(p: ProgramacaoSalva): Promise<string>;
  listar(): Promise<ProgramacaoResumo[]>;
  carregar(id: string): Promise<ProgramacaoCarregada>;
  excluir(id: string): Promise<void>;
}

interface Registro extends Omit<ProgramacaoSalva, "id"> {
  id: string;
  atualizadoEm: string;
}

const CHAVE = "roteirizador-notas:programacoes";

/** Armazenamento em memória quando o localStorage não está disponível (SSR/testes). */
function criarArmazenamento(): Pick<Storage, "getItem" | "setItem"> {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* acesso bloqueado */
  }
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

export function repositorioLocal(armazenamento = criarArmazenamento()): RepositorioProgramacoes {
  const ler = (): Registro[] => {
    try {
      return JSON.parse(armazenamento.getItem(CHAVE) ?? "[]") as Registro[];
    } catch {
      return [];
    }
  };
  const gravar = (lista: Registro[]) => armazenamento.setItem(CHAVE, JSON.stringify(lista));
  const novoId = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  return {
    async salvar(p) {
      const lista = ler();
      const id = p.id && lista.some((r) => r.id === p.id) ? p.id : novoId();
      const registro: Registro = { ...p, id, atualizadoEm: new Date().toISOString() };
      gravar([registro, ...lista.filter((r) => r.id !== id)]);
      return id;
    },
    async listar() {
      return ler()
        .sort((a, b) => b.data.localeCompare(a.data) || b.atualizadoEm.localeCompare(a.atualizadoEm))
        .map((r) => ({
          id: r.id,
          nome: r.nome,
          data_programacao: r.data,
          updated_at: r.atualizadoEm,
          resumo: {
            equipes: r.equipes.filter((e) => e.ativa).length,
            paradas: Object.values(r.rotas).flat().length,
            naoAtendidas: r.naoAtendidas.length,
          },
        }));
    },
    async carregar(id) {
      const r = ler().find((x) => x.id === id);
      if (!r) throw new Error("Programação não encontrada");
      return {
        programacao: { id: r.id, nome: r.nome, data: r.data },
        cfg: { ...CONFIG_PADRAO, ...r.cfg },
        equipes: r.equipes,
        rotas: r.rotas,
        travadas: r.travadas,
        naoAtendidas: r.naoAtendidas,
        aprovacao: r.aprovacao ?? null,
      };
    },
    async excluir(id) {
      gravar(ler().filter((r) => r.id !== id));
    },
  };
}

const repositorio: RepositorioProgramacoes = repositorioLocal();

export const salvarProgramacao = (p: ProgramacaoSalva) => repositorio.salvar(p);
export const listarProgramacoes = () => repositorio.listar();
export const carregarProgramacao = (id: string) => repositorio.carregar(id);
export const excluirProgramacao = (id: string) => repositorio.excluir(id);
