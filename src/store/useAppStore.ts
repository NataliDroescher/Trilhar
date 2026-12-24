import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Diagnostico, Dataset } from "@/lib/excel/buildDataset";
import {
  CONFIG_PADRAO,
  type Configuracao,
  type Equipe,
  type EquipeFonte,
  type NaoAtendida,
  type Parada,
  type Rotas,
} from "@/lib/domain/types";
import { amanhaIso } from "@/lib/domain/format";
import type { RequisitosServico } from "@/lib/scheduling/modelo";
import { AJUSTES_VAZIOS, type AjustesViagem } from "@/lib/travel/ajustes";
import { dataLocal, montarViagem, type MatrizDoDia } from "@/lib/travel/cliente";
import type { Area } from "@/lib/travel/geometria";
import type { PrevisaoDoDia } from "@/lib/weather/tipos";
import type { Aprovacao } from "@/lib/despacho/aprovacao";
import type { CruzamentoNaTela } from "@/lib/despacho/conflitos";
import { otimizarOrdem } from "@/lib/routing/optimize";
import { atribuirManual } from "@/lib/routing/manual";
import { toast } from "sonner";
import { aplicarRequisitosPorTipo } from "@/lib/excel/visitas";
import { criarContexto } from "@/lib/scheduling/contexto";
import { metricasDaRota } from "@/lib/scheduling/metricas";
import { ordenarEstrito } from "@/lib/scheduling/ordemEstrita";
import type { PropostaRegiao } from "@/lib/scheduling/roteirizarRegiao";
import { folgaPorSla } from "@/lib/travel/ajustes";
import { climaDaPrevisao } from "@/lib/weather/previsao";
import { aplicarLocalizacao, type Localizacoes } from "@/lib/territorio/localizador";
import type { BloqueioViagem, DesvioReal } from "@/lib/travel/ajustes";

export type FonteDados =
  | { tipo: "pasta"; nome: string; handle: unknown }
  | { tipo: "arquivos"; nome: string; files: File[] }
  | { tipo: "exemplo"; nome: string };

export interface Filtros {
  prioridades: number[]; // 1,2,3,4 (4 = 4+)
  tipo: string | null;
  status: "todos" | "nao" | "sim";
  busca: string;
}

export interface Programacao {
  id: string | null;
  nome: string;
  data: string;
}

/** Id do perfil de programação (ver src/lib/scheduling/perfis.ts). */
export type CriterioRoteirizacao = string;

/**
 * Prévia do roteiro: o resultado da roteirização já aparece no mapa e no painel, mas só vale
 * depois de Confirmar. Descartar volta exatamente ao que havia antes.
 */
export interface PreviaRoteiro {
  origem: "automatica" | "selecao";
  antes: Pick<Estado, "rotas" | "naoAtendidas" | "travadas" | "criterioAtivo" | "opcaoAlternativa">;
}

export interface AlvoDesenho {
  tipo: Area["tipo"];
  lista: "multiplicadores" | "bloqueios" | "zonasRisco";
  id: string;
}
export interface OpcaoRoteirizacao {
  rotas: Rotas;
  naoAtendidas: NaoAtendida[];
  criterio: CriterioRoteirizacao;
}

/** O que o painel de detalhes mostra (null = conflitos e avisos do dia). */
export type Detalhe = { tipo: "nota" | "equipe"; id: string } | null;

/** Disposição do centro da tela de despacho. */
export type VisaoDespacho = "mapa" | "cronograma" | "grade";

export interface PaineisAbertos {
  notas: boolean;
  detalhes: boolean;
  cronograma: boolean;
}

/** Fotografia do roteiro antes de uma mudança (para desfazer). */
type Retrato = Pick<
  Estado,
  | "rotas"
  | "travadas"
  | "naoAtendidas"
  | "criterioAtivo"
  | "opcaoAlternativa"
  | "previa"
  | "reagendadasClima"
>;
const MAX_HISTORICO = 20;

interface Estado {
  dataset: Dataset | null;
  diagnostico: Diagnostico | null;
  fonte: FonteDados | null;
  carregando: string | null;
  diagnosticoAberto: boolean;

  equipes: Equipe[];
  rotas: Rotas;
  travadas: Record<string, boolean>;
  naoAtendidas: NaoAtendida[];
  criterioAtivo: CriterioRoteirizacao | null;
  opcaoAlternativa: OpcaoRoteirizacao | null;
  selecao: string[];
  /**
   * Equipes visíveis no mapa e nas listas (menu Equipes). Vazio = todas. Só visualização:
   * não altera o roteiro nem a conferência de conflitos.
   */
  equipesVisiveis: string[];
  /** O que o painel da esquerda mostra. */
  listaEsquerda: ListaEsquerda;
  setListaEsquerda: (l: ListaEsquerda) => void;
  setEquipesVisiveis: (ids: string[]) => void;
  filtros: Filtros;
  cfg: Configuracao;
  programacao: Programacao;
  foco: { id: string; n: number } | null;
  impressao: string | null;
  abaLateral: "notas" | "roteiros";

  /** Tela de despacho: visão do centro, painéis abertos e o que está em detalhe. */
  visao: VisaoDespacho;
  setVisao: (v: VisaoDespacho) => void;
  paineis: PaineisAbertos;
  setPainel: (p: keyof PaineisAbertos, aberto: boolean) => void;
  detalhe: Detalhe;
  setDetalhe: (d: Detalhe) => void;
  /** Lista de notas restrita a um aviso (ex.: notas com chuva); null = sem recorte. */
  recorte: { rotulo: string; ids: string[] } | null;
  setRecorte: (r: { rotulo: string; ids: string[] } | null) => void;
  /** No cronograma, mostrar só as equipes com conflito. */
  soConflitos: boolean;
  setSoConflitos: (v: boolean) => void;
  /** Cruzamentos conferidos pelo mapa (não persistido). */
  cruzamentos: CruzamentoNaTela[];
  setCruzamentos: (c: CruzamentoNaTela[]) => void;

  /** Última aprovação do planejador; só vale enquanto o roteiro não mudar. */
  aprovacao: Aprovacao | null;
  aprovarProgramacao: () => void;
  /** Mudanças de roteiro que podem ser desfeitas (não persistido). */
  historico: Retrato[];
  guardarHistorico: (antes: Retrato) => void;
  desfazer: () => void;

  /** Cadastros do planejador (guardados no navegador até haver banco). */
  ajustesViagem: AjustesViagem;
  /** Requisitos por tipo de serviço (chave normalizada) — sobrescrevem a planilha. */
  requisitosTipo: Record<string, RequisitosServico>;
  /** Matriz de viagem do último cálculo (não persistida; o cache de pares é persistido à parte). */
  matrizViagem: MatrizDoDia | null;
  cadastrosAberto: string | null;
  /** Previsão do tempo do dia programado (não persistida; o servidor guarda o cache). */
  previsaoClima: PrevisaoDoDia | null;
  setPrevisaoClima: (p: PrevisaoDoDia | null) => void;
  /** Visitas reagendadas por risco climático nesta programação (indicador). */
  reagendadasClima: string[];
  /** Aplica uma proposta de reagendamento por clima. */
  aplicarReagendamentoClima: (rotas: Rotas, naoAtendidas: NaoAtendida[], ids: string[]) => void;
  /** Padrão informado pelo servidor (TRAVEL_PROVIDER), usado quando o planejador não escolheu. Não é persistido. */
  provedorPadraoServidor: "linha_reta" | "ors" | "osrm" | null;
  setProvedorPadraoServidor: (p: "linha_reta" | "ors" | "osrm") => void;
  /** Área sendo desenhada no mapa e o item de ajuste que vai recebê-la. */
  desenhoArea: AlvoDesenho | null;

  /** Cidade e bairro de cada equipamento (pela coordenada; persistido). */
  localizacoes: Localizacoes;
  setLocalizacoes: (patch: Localizacoes) => void;
  /** Próximo dia bom das notas barradas pelo clima (visita → "AAAA-MM-DD" ou null). */
  remarcacoesClima: Record<string, string | null>;
  setRemarcacoesClima: (r: Record<string, string | null>) => void;
  /** Última leitura do mapa público de interdições (não persistida). */
  infoMapaBloqueios: { obtidoEm: string | null; total: number; aviso?: string | undefined } | null;
  /** Troca os bloqueios automáticos pelos do mapa atual (os manuais ficam). */
  substituirBloqueiosAutomaticos: (
    lista: BloqueioViagem[],
    info: { obtidoEm: string | null; aviso?: string | undefined },
  ) => void;
  /** Junta desvios reais calculados para a assinatura de bloqueios dada. */
  juntarDesviosReais: (assinatura: string, trechos: Record<string, DesvioReal>) => void;

  setAjustesViagem: (patch: Partial<AjustesViagem>) => void;
  setRequisitoTipo: (chave: string, req: RequisitosServico | null) => void;
  setMatrizViagem: (m: MatrizDoDia | null) => void;
  abrirCadastros: (aba: string | null) => void;
  iniciarDesenho: (alvo: AlvoDesenho) => void;
  concluirDesenho: (area: Area | null) => void;

  setCarregando: (msg: string | null) => void;
  setDados: (dataset: Dataset, diagnostico: Diagnostico, fonte: FonteDados) => void;
  setDiagnosticoAberto: (v: boolean) => void;
  setAbaLateral: (a: "notas" | "roteiros") => void;

  adicionarEquipe: (e: Omit<Equipe, "cor"> & { cor?: number }) => void;
  atualizarEquipe: (id: string, patch: Partial<Equipe>) => void;
  removerEquipe: (id: string) => void;

  alternarSelecao: (id: string) => void;
  definirSelecao: (ids: string[]) => void;
  adicionarSelecao: (ids: string[]) => void;
  limparSelecao: () => void;
  focar: (id: string) => void;

  atribuir: (ids: string[], equipeId: string) => void;
  removerAtribuicao: (ids: string[]) => void;
  reordenar: (equipeId: string, ordem: string[]) => void;
  otimizarEquipe: (equipeId: string) => void;
  alternarTrava: (id: string) => void;
  travarEquipe: (equipeId: string, travar: boolean) => void;
  aplicarRoteirizacao: (rotas: Rotas, naoAtendidas: NaoAtendida[]) => void;
  /**
   * Prévia da roteirização de uma região: o resultado já aparece no mapa e no painel (e pode ser
   * editado), mas pode ser descartado — volta exatamente ao plano anterior.
   */
  /** Roteiro em prévia no mapa, aguardando Confirmar/Descartar (persistida). */
  previa: PreviaRoteiro | null;
  confirmarPrevia: () => void;
  descartarPrevia: () => void;
  /** Prévia da roteirização da seleção (lista para escolher; não aplicada; não persistida). */
  propostaRegiao: PropostaRegiao | null;
  setPropostaRegiao: (p: PropostaRegiao | null) => void;
  /**
   * Inclui no roteiro o que foi escolhido na prévia: rotas das equipes editadas (ordem final),
   * não atendidas da seleção e os ids da seleção que entraram.
   */
  incluirRegiao: (rotas: Rotas, naoAtendidas: NaoAtendida[], selecionados: string[]) => void;
  aplicarComparacao: (ativa: OpcaoRoteirizacao, alternativa: OpcaoRoteirizacao) => void;
  alternarComparacao: () => void;
  limparRotas: (somenteNaoTravadas: boolean) => void;

  setFiltros: (patch: Partial<Filtros>) => void;
  setCfg: (patch: Partial<Configuracao>) => void;
  setProgramacao: (patch: Partial<Programacao>) => void;
  carregarProgramacao: (p: {
    programacao: Programacao;
    cfg: Configuracao;
    equipes: Equipe[];
    rotas: Rotas;
    travadas: Record<string, boolean>;
    naoAtendidas: NaoAtendida[];
    aprovacao?: Aprovacao | null | undefined;
  }) => void;
  novaProgramacao: () => void;
  setImpressao: (id: string | null) => void;
}

/** Painel da esquerda: notas ou equipes por região. */
export type ListaEsquerda = "notas" | "regioes";

export const PADRAO_EQUIPE = { maxServicos: 10, kmMax: 120 };

/** Atributos que vêm da planilha de equipes e alimentam as restrições do motor. */
const ATRIBUTOS_PLANILHA = [
  "habilidades",
  "inicioJornada",
  "almoco",
  "horaExtraMaxMin",
  "raioMaxKm",
  "estoque",
] as const;

function atributosDaFonte(f: EquipeFonte): Partial<Equipe> {
  const r: Partial<Equipe> = {};
  for (const k of ATRIBUTOS_PLANILHA)
    if (f[k] !== undefined) (r as Record<string, unknown>)[k] = f[k];
  return r;
}

function proximaCor(equipes: Equipe[]): number {
  const usadas = new Set(equipes.map((e) => e.cor));
  for (let c = 1; c <= 8; c++) if (!usadas.has(c)) return c;
  return (equipes.length % 8) + 1;
}

/** Equipes salvas por uma versão sem limite de KM/serviços: completa com o padrão. */
export function completarEquipes(equipes: Equipe[]): Equipe[] {
  return equipes.map((e) => ({
    ...e,
    maxServicos: e.maxServicos ?? PADRAO_EQUIPE.maxServicos,
    kmMax: e.kmMax ?? PADRAO_EQUIPE.kmMax,
  }));
}

function mesclarEquipes(atuais: Equipe[], fonte: EquipeFonte[]): Equipe[] {
  const lista = [...atuais];
  for (const f of fonte) {
    const i = lista.findIndex((e) => e.id === f.id);
    if (i >= 0) {
      const atual = lista[i]!;
      if (!atual.manual) {
        // Região e divisão vêm sempre da planilha.
        const daPlanilha = { nome: f.nome, base: f.base, regiao: f.regiao, divisao: f.divisao };
        if (atual.restricoesManuais) lista[i] = { ...atual, ...daPlanilha };
        else {
          const limpa = { ...atual };
          for (const k of ATRIBUTOS_PLANILHA) delete limpa[k];
          lista[i] = { ...limpa, ...daPlanilha, ...atributosDaFonte(f) };
        }
      }
    } else {
      lista.push({
        ...f,
        ...PADRAO_EQUIPE,
        maxServicos: f.maxServicos ?? PADRAO_EQUIPE.maxServicos,
        kmMax: f.kmMax ?? PADRAO_EQUIPE.kmMax,
        ativa: true,
        manual: false,
        cor: proximaCor(lista),
      });
    }
  }
  return lista;
}

function mapaParadas(dataset: Dataset | null): Map<string, Parada> {
  return new Map((dataset?.paradas ?? []).map((p) => [p.id, p]));
}

/** Distância do dia: matriz carregada (se houver) com os ajustes do planejador. */
function distAtual(s: Pick<Estado, "matrizViagem" | "cfg" | "ajustesViagem" | "programacao">) {
  return montarViagem(
    s.matrizViagem?.matriz ?? null,
    s.cfg,
    s.ajustesViagem,
    dataLocal(s.programacao.data),
  ).dist;
}

/**
 * Atribuições manuais podem passar dos limites (jornada, KM, serviços, janela, habilidade…):
 * o sistema deixa, mas avisa. Usa a mesma simulação do motor, com distâncias e clima do dia.
 */
function avisarLimites(s: Estado, equipeIds: string[]) {
  const vd = montarViagem(
    s.matrizViagem?.matriz ?? null,
    s.cfg,
    s.ajustesViagem,
    dataLocal(s.programacao.data),
  );
  const ctx = criarContexto(s.cfg, vd.dist, {
    viagem: vd.viagem,
    clima: climaDaPrevisao(s.previsaoClima),
    folgaViagem: folgaPorSla(s.ajustesViagem.folgaSla, new Date()),
  });
  const porId = new Map(
    aplicarLocalizacao(
      aplicarRequisitosPorTipo(s.dataset?.paradas ?? [], s.requisitosTipo),
      s.localizacoes,
    ).map((p) => [p.id, p]),
  );
  for (const id of new Set(equipeIds)) {
    const e = s.equipes.find((x) => x.id === id);
    if (!e) continue;
    const paradas = (s.rotas[id] ?? []).map((v) => porId.get(v)).filter((p): p is Parada => !!p);
    const m = metricasDaRota(e, paradas, ctx);
    const problemas = [
      m.violacoes.jornada && `passa da jornada: ${Math.round(m.tempoTotalMin)} min de trabalho`,
      m.violacoes.km && `passa do limite de KM: ${m.kmTotal.toFixed(1)} de ${e.kmMax} km`,
      m.violacoes.servicos && `passa do limite de serviços: ${m.servicos} de ${e.maxServicos}`,
      ...(m.alertas ?? []),
    ].filter((x): x is string => !!x);
    if (problemas.length)
      toast.warning(`${e.nome}: atribuição fora dos limites`, {
        id: `limites-${e.id}`,
        description: `${problemas.join(" · ")}. A atribuição foi mantida; ajuste se necessário.`,
      });
  }
}

/** Ordena a rota de uma equipe: estrita por prioridade (se configurado) ou menor trajeto. */
function ordenarRota(
  s: Estado,
  equipe: Equipe,
  lista: Parada[],
  dist: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number,
): Parada[] {
  return s.cfg.ordemEstritaPrioridade
    ? ordenarEstrito(equipe.base, lista, dist, s.cfg.retornarBase)
    : otimizarOrdem(equipe.base, lista, dist, s.cfg.retornarBase, false);
}

/** Abre a prévia guardando o estado atual (ou mantém a já aberta, com o "antes" original). */
function comPrevia(s: Estado, origem: PreviaRoteiro["origem"]): PreviaRoteiro {
  return (
    s.previa ?? {
      origem,
      antes: {
        rotas: s.rotas,
        naoAtendidas: s.naoAtendidas,
        travadas: s.travadas,
        criterioAtivo: s.criterioAtivo,
        opcaoAlternativa: s.opcaoAlternativa,
      },
    }
  );
}

function semIds(rotas: Rotas, ids: Set<string>): Rotas {
  const r: Rotas = {};
  for (const [k, v] of Object.entries(rotas)) r[k] = v.filter((id) => !ids.has(id));
  return r;
}

export const useAppStore = create<Estado>()(
  persist(
    (set, get) => ({
      dataset: null,
      diagnostico: null,
      fonte: null,
      carregando: null,
      diagnosticoAberto: false,
      equipes: [],
      rotas: {},
      travadas: {},
      naoAtendidas: [],
      criterioAtivo: null,
      opcaoAlternativa: null,
      selecao: [],
      equipesVisiveis: [],
      listaEsquerda: "notas",
      setListaEsquerda: (listaEsquerda) => set({ listaEsquerda }),
      setEquipesVisiveis: (ids) => set({ equipesVisiveis: ids }),
      filtros: { prioridades: [], tipo: null, status: "todos", busca: "" },
      cfg: CONFIG_PADRAO,
      programacao: { id: null, nome: "", data: amanhaIso() },
      foco: null,
      impressao: null,
      abaLateral: "notas",
      visao: "mapa",
      setVisao: (visao) => set({ visao }),
      paineis: {
        notas: true,
        // Em tela estreita os detalhes começam recolhidos, para sobrar espaço para o mapa.
        detalhes: typeof window === "undefined" || window.innerWidth >= 1200,
        cronograma: true,
      },
      setPainel: (p, aberto) => set((s) => ({ paineis: { ...s.paineis, [p]: aberto } })),
      detalhe: null,
      setDetalhe: (detalhe) =>
        set((s) => ({
          detalhe,
          paineis: detalhe ? { ...s.paineis, detalhes: true } : s.paineis,
        })),
      recorte: null,
      setRecorte: (recorte) => set({ recorte }),
      soConflitos: false,
      setSoConflitos: (soConflitos) => set({ soConflitos }),
      cruzamentos: [],
      setCruzamentos: (cruzamentos) => set({ cruzamentos }),
      aprovacao: null,
      aprovarProgramacao: () =>
        set((s) => ({
          previa: null,
          selecao: [],
          aprovacao: {
            em: new Date().toISOString(),
            data: s.programacao.data,
            rotas: s.rotas,
          },
        })),
      historico: [],
      guardarHistorico: (antes) =>
        set((s) => ({ historico: [...s.historico, antes].slice(-MAX_HISTORICO) })),
      desfazer: () =>
        set((s) => {
          const antes = s.historico.at(-1);
          return antes ? { ...antes, historico: s.historico.slice(0, -1) } : {};
        }),
      ajustesViagem: AJUSTES_VAZIOS,
      requisitosTipo: {},
      matrizViagem: null,
      cadastrosAberto: null,
      provedorPadraoServidor: null,
      previsaoClima: null,
      setPrevisaoClima: (previsaoClima) => set({ previsaoClima }),
      reagendadasClima: [],
      aplicarReagendamentoClima: (novas, naoAtendidas, ids) =>
        set((s) => {
          const rotas: Rotas = { ...s.rotas, ...novas };
          const jaNao = new Set(s.naoAtendidas.map((n) => n.idEquipamento));
          const atribuidas = new Set(Object.values(rotas).flat());
          return {
            rotas,
            naoAtendidas: [
              ...s.naoAtendidas.filter((n) => !atribuidas.has(n.idEquipamento)),
              ...naoAtendidas.filter((n) => !jaNao.has(n.idEquipamento)),
            ],
            reagendadasClima: [...new Set([...s.reagendadasClima, ...ids])],
          };
        }),
      setProvedorPadraoServidor: (provedorPadraoServidor) => set({ provedorPadraoServidor }),
      desenhoArea: null,
      localizacoes: {},
      setLocalizacoes: (patch) => set((s) => ({ localizacoes: { ...s.localizacoes, ...patch } })),
      remarcacoesClima: {},
      setRemarcacoesClima: (remarcacoesClima) => set({ remarcacoesClima }),
      infoMapaBloqueios: null,
      substituirBloqueiosAutomaticos: (lista, info) =>
        set((s) => {
          // Mantém o "desligado" que o planejador escolheu para um bloqueio automático.
          const desligados = new Set(
            s.ajustesViagem.bloqueios
              .filter((b) => b.origem === "automatico" && !b.ativo)
              .map((b) => b.id),
          );
          const manuais = s.ajustesViagem.bloqueios.filter((b) => b.origem !== "automatico");
          return {
            ajustesViagem: {
              ...s.ajustesViagem,
              bloqueios: [
                ...manuais,
                ...lista.map((b) => (desligados.has(b.id) ? { ...b, ativo: false } : b)),
              ],
            },
            infoMapaBloqueios: { ...info, total: lista.length },
          };
        }),
      juntarDesviosReais: (assinatura, trechos) =>
        set((s) => {
          const atual = s.ajustesViagem.desviosReais;
          const base = atual?.assinatura === assinatura ? atual.trechos : {};
          return {
            ajustesViagem: {
              ...s.ajustesViagem,
              desviosReais: { assinatura, trechos: { ...base, ...trechos } },
            },
          };
        }),

      setAjustesViagem: (patch) =>
        set((s) => ({ ajustesViagem: { ...s.ajustesViagem, ...patch } })),
      setRequisitoTipo: (chave, req) =>
        set((s) => {
          const requisitosTipo = { ...s.requisitosTipo };
          if (req) requisitosTipo[chave] = req;
          else delete requisitosTipo[chave];
          return { requisitosTipo };
        }),
      setMatrizViagem: (matrizViagem) => set({ matrizViagem }),
      abrirCadastros: (cadastrosAberto) => set({ cadastrosAberto }),
      iniciarDesenho: (alvo) => set({ desenhoArea: alvo, cadastrosAberto: null }),
      concluirDesenho: (area) =>
        set((s) => {
          const alvo = s.desenhoArea;
          if (!alvo || !area) return { desenhoArea: null, cadastrosAberto: "deslocamento" };
          const lista = (s.ajustesViagem[alvo.lista] as { id: string; area: Area | null }[]).map(
            (x) => (x.id === alvo.id ? { ...x, area } : x),
          );
          return {
            desenhoArea: null,
            cadastrosAberto: "deslocamento",
            ajustesViagem: { ...s.ajustesViagem, [alvo.lista]: lista },
          };
        }),

      setCarregando: (carregando) => set({ carregando }),
      setDados: (dataset, diagnostico, fonte) =>
        set((s) => {
          const ids = new Set(dataset.paradas.map((p) => p.id));
          return {
            dataset,
            diagnostico,
            fonte,
            equipes: mesclarEquipes(s.equipes, dataset.equipesFonte),
            selecao: s.selecao.filter((id) => ids.has(id)),
            detalhe: null,
            recorte: null,
          };
        }),
      setDiagnosticoAberto: (diagnosticoAberto) => set({ diagnosticoAberto }),
      setAbaLateral: (abaLateral) => set({ abaLateral }),

      adicionarEquipe: (e) =>
        set((s) => ({
          equipes: [...s.equipes, { ...e, cor: e.cor ?? proximaCor(s.equipes) } as Equipe],
        })),
      atualizarEquipe: (id, patch) =>
        set((s) => ({ equipes: s.equipes.map((e) => (e.id === id ? { ...e, ...patch } : e)) })),
      removerEquipe: (id) =>
        set((s) => {
          const rotas = { ...s.rotas };
          const liberados = rotas[id] ?? [];
          delete rotas[id];
          const travadas = { ...s.travadas };
          liberados.forEach((x) => delete travadas[x]);
          return { equipes: s.equipes.filter((e) => e.id !== id), rotas, travadas };
        }),

      alternarSelecao: (id) =>
        set((s) => ({
          selecao: s.selecao.includes(id) ? s.selecao.filter((x) => x !== id) : [...s.selecao, id],
        })),
      definirSelecao: (ids) => set({ selecao: [...new Set(ids)] }),
      adicionarSelecao: (ids) => set((s) => ({ selecao: [...new Set([...s.selecao, ...ids])] })),
      limparSelecao: () => set({ selecao: [] }),
      focar: (id) =>
        set((s) => ({
          foco: { id, n: (s.foco?.n ?? 0) + 1 },
          detalhe: { tipo: "nota", id },
        })),

      atribuir: (ids, equipeId) => {
        const s = get();
        const equipe = s.equipes.find((e) => e.id === equipeId);
        if (!equipe) return;
        const dist = distAtual(s);
        const paradas = mapaParadas(s.dataset);
        const rotas = atribuirManual(s.rotas, ids, equipe, paradas, s.cfg, dist);
        if (s.cfg.ordemEstritaPrioridade)
          rotas[equipeId] = ordenarRota(
            s,
            equipe,
            (rotas[equipeId] ?? []).map((id) => paradas.get(id)).filter((p): p is Parada => !!p),
            dist,
          ).map((p) => p.id);
        const conjunto = new Set(ids);
        const travadas = { ...s.travadas };
        ids.forEach((id) => (travadas[id] = true));
        const origem = Object.entries(s.rotas)
          .filter(([, v]) => v.some((x) => conjunto.has(x)))
          .map(([k]) => k);
        set({
          rotas,
          travadas,
          naoAtendidas: s.naoAtendidas.filter((n) => !conjunto.has(n.idEquipamento)),
        });
        avisarLimites(get(), [equipeId, ...origem]);
      },
      removerAtribuicao: (ids) =>
        set((s) => {
          const conjunto = new Set(ids);
          const travadas = { ...s.travadas };
          ids.forEach((id) => delete travadas[id]);
          return { rotas: semIds(s.rotas, conjunto), travadas };
        }),
      reordenar: (equipeId, ordem) => {
        set((s) => ({ rotas: { ...s.rotas, [equipeId]: ordem } }));
        avisarLimites(get(), [equipeId]);
      },
      otimizarEquipe: (equipeId) => {
        const s = get();
        const equipe = s.equipes.find((e) => e.id === equipeId);
        if (!equipe) return;
        const paradas = mapaParadas(s.dataset);
        const dist = distAtual(s);
        const lista = (s.rotas[equipeId] ?? [])
          .map((id) => paradas.get(id))
          .filter((p): p is Parada => !!p);
        set({
          rotas: {
            ...s.rotas,
            [equipeId]: ordenarRota(s, equipe, lista, dist).map((p) => p.id),
          },
        });
        avisarLimites(get(), [equipeId]);
      },
      alternarTrava: (id) =>
        set((s) => {
          const travadas = { ...s.travadas };
          if (travadas[id]) delete travadas[id];
          else travadas[id] = true;
          return { travadas };
        }),
      travarEquipe: (equipeId, travar) =>
        set((s) => {
          const travadas = { ...s.travadas };
          (s.rotas[equipeId] ?? []).forEach((id) => {
            if (travar) travadas[id] = true;
            else delete travadas[id];
          });
          return { travadas };
        }),
      aplicarRoteirizacao: (novas, naoAtendidas) =>
        set((s) => {
          const rotas: Rotas = {};
          // Mantém travadas de equipes que não participaram da roteirização
          for (const [eq, ids] of Object.entries(s.rotas)) {
            if (!(eq in novas)) {
              const fixas = ids.filter((id) => s.travadas[id]);
              if (fixas.length) rotas[eq] = fixas;
            }
          }
          Object.assign(rotas, novas);
          return { rotas, naoAtendidas, abaLateral: "roteiros" };
        }),
      previa: null,
      confirmarPrevia: () => set({ previa: null, selecao: [] }),
      descartarPrevia: () => set((s) => (s.previa ? { ...s.previa.antes, previa: null } : {})),
      propostaRegiao: null,
      setPropostaRegiao: (p) => set({ propostaRegiao: p }),
      incluirRegiao: (novas, naoAtendidas, selecionados) => {
        set((s) => {
          const rotas: Rotas = {
            ...semIds(s.rotas, new Set(Object.values(novas).flat())),
            ...novas,
          };
          const atribuidas = new Set(Object.values(rotas).flat());
          const daSelecao = new Set(selecionados);
          return {
            rotas,
            naoAtendidas: [
              ...s.naoAtendidas.filter(
                (n) => !atribuidas.has(n.idEquipamento) && !daSelecao.has(n.idEquipamento),
              ),
              ...naoAtendidas,
            ],
            propostaRegiao: null,
            previa: comPrevia(s, "selecao"),
            selecao: [],
            abaLateral: "roteiros",
          };
        });
        avisarLimites(get(), Object.keys(novas));
      },
      limparRotas: (somenteNaoTravadas) =>
        set((s) => {
          if (!somenteNaoTravadas)
            return {
              rotas: {},
              travadas: {},
              naoAtendidas: [],
              criterioAtivo: null,
              opcaoAlternativa: null,
            };
          const rotas: Rotas = {};
          for (const [eq, ids] of Object.entries(s.rotas))
            rotas[eq] = ids.filter((id) => s.travadas[id]);
          return { rotas, naoAtendidas: [] };
        }),

      setFiltros: (patch) => set((s) => ({ filtros: { ...s.filtros, ...patch } })),
      aplicarComparacao: (ativa, alternativa) =>
        set((s) => {
          const rotas: Rotas = {};
          for (const [eq, ids] of Object.entries(s.rotas))
            if (!(eq in ativa.rotas)) {
              const fixas = ids.filter((id) => s.travadas[id]);
              if (fixas.length) rotas[eq] = fixas;
            }
          Object.assign(rotas, ativa.rotas);
          return {
            rotas,
            naoAtendidas: ativa.naoAtendidas,
            criterioAtivo: ativa.criterio,
            opcaoAlternativa: alternativa,
            previa: comPrevia(s, "automatica"),
            abaLateral: "roteiros",
          };
        }),
      alternarComparacao: () =>
        set((s) => {
          if (!s.opcaoAlternativa || !s.criterioAtivo) return {};
          const atual: OpcaoRoteirizacao = {
            rotas: s.rotas,
            naoAtendidas: s.naoAtendidas,
            criterio: s.criterioAtivo,
          };
          const prox = s.opcaoAlternativa;
          const rotas: Rotas = {};
          for (const [eq, ids] of Object.entries(s.rotas))
            if (!(eq in prox.rotas)) {
              const fixas = ids.filter((id) => s.travadas[id]);
              if (fixas.length) rotas[eq] = fixas;
            }
          Object.assign(rotas, prox.rotas);
          return {
            rotas,
            naoAtendidas: prox.naoAtendidas,
            criterioAtivo: prox.criterio,
            opcaoAlternativa: atual,
          };
        }),
      setCfg: (patch) => set((s) => ({ cfg: { ...s.cfg, ...patch } })),
      setProgramacao: (patch) => set((s) => ({ programacao: { ...s.programacao, ...patch } })),
      carregarProgramacao: (p) =>
        set({
          programacao: p.programacao,
          cfg: p.cfg,
          equipes: completarEquipes(p.equipes),
          rotas: p.rotas,
          travadas: p.travadas,
          naoAtendidas: p.naoAtendidas,
          criterioAtivo: null,
          opcaoAlternativa: null,
          selecao: [],
          previa: null,
          abaLateral: "roteiros",
          aprovacao: p.aprovacao ?? null,
          historico: [],
          detalhe: null,
          recorte: null,
        }),
      novaProgramacao: () =>
        set((s) => ({
          programacao: { id: null, nome: "", data: amanhaIso() },
          rotas: {},
          travadas: {},
          naoAtendidas: [],
          criterioAtivo: null,
          opcaoAlternativa: null,
          selecao: [],
          previa: null,
          equipes: s.equipes,
          reagendadasClima: [],
          aprovacao: null,
          historico: [],
          detalhe: null,
          recorte: null,
        })),
      setImpressao: (impressao) => set({ impressao }),
    }),
    {
      name: "roteirizador-notas:rascunho",
      version: 3,
      // v1 → v2: configuração ganhou perfil, pesos e política de clima.
      migrate: (persistido, versao) => {
        const s = (persistido ?? {}) as Partial<Estado>;
        if (versao < 2) s.cfg = { ...CONFIG_PADRAO, ...(s.cfg ?? {}) };
        // v2 → v3: "linha reta" podia ter sido gravada automaticamente (padrão do servidor lido
        // antes da chave do ORS existir). Descarta para voltar a seguir o padrão do servidor.
        if (versao < 3 && s.cfg?.provedorViagem === "linha_reta") {
          const cfg = { ...s.cfg };
          delete cfg.provedorViagem;
          s.cfg = cfg;
        }
        return s as Estado;
      },
      merge: (persistido, atual) => {
        const p = (persistido ?? {}) as Partial<Estado>;
        return {
          ...atual,
          ...p,
          equipes: completarEquipes(p.equipes ?? atual.equipes),
          cfg: { ...CONFIG_PADRAO, ...(p.cfg ?? {}) },
          paineis: { ...atual.paineis, ...(p.paineis ?? {}) },
          ajustesViagem: { ...AJUSTES_VAZIOS, ...(p.ajustesViagem ?? {}) },
        };
      },
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: (s) => ({
        equipes: s.equipes,
        rotas: s.rotas,
        travadas: s.travadas,
        naoAtendidas: s.naoAtendidas,
        criterioAtivo: s.criterioAtivo,
        opcaoAlternativa: s.opcaoAlternativa,
        cfg: s.cfg,
        programacao: s.programacao,
        filtros: s.filtros,
        ajustesViagem: s.ajustesViagem,
        requisitosTipo: s.requisitosTipo,
        reagendadasClima: s.reagendadasClima,
        previa: s.previa,
        localizacoes: s.localizacoes,
        remarcacoesClima: s.remarcacoesClima,
        aprovacao: s.aprovacao,
        visao: s.visao,
        paineis: s.paineis,
      }),
    },
  ),
);

/** Mapa equipamento → equipe atribuída. */
export function mapaAtribuicao(rotas: Rotas): Map<string, { equipeId: string; ordem: number }> {
  const m = new Map<string, { equipeId: string; ordem: number }>();
  for (const [eq, ids] of Object.entries(rotas))
    ids.forEach((id, i) => m.set(id, { equipeId: eq, ordem: i + 1 }));
  return m;
}

/**
 * Equipes visíveis de fato: as escolhidas que ainda estão no roteiro (receberam notas).
 * null = todas (nada escolhido, ou nenhuma das escolhidas está no roteiro novo).
 */
export function equipesVisiveisEfetivas(
  escolhidas: readonly string[],
  rotas: Rotas,
): ReadonlySet<string> | null {
  const ids = escolhidas.filter((id) => (rotas[id]?.length ?? 0) > 0);
  return ids.length ? new Set(ids) : null;
}

/** Provedor de viagem em uso: escolha do planejador ou, se não houver, o padrão do servidor. */
export function provedorEfetivo(
  s: Pick<Estado, "cfg" | "provedorPadraoServidor">,
): "linha_reta" | "ors" | "osrm" {
  return s.cfg.provedorViagem ?? s.provedorPadraoServidor ?? "linha_reta";
}
