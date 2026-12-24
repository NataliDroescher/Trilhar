import { beforeEach, describe, expect, it } from "vitest";
import { mesmasRotas, situacaoProgramacao } from "@/lib/despacho/aprovacao";
import { conflitosPorEquipe, impedeAprovacao, lugaresDivididos } from "@/lib/despacho/conflitos";
import type { Equipe, Parada } from "@/lib/domain/types";
import type { MetricasRota } from "@/lib/routing/metrics";
import { repositorioLocal } from "@/lib/persistence/programacoes";
import { useAppStore } from "@/store/useAppStore";

const st = () => useAppStore.getState();
const inicial = useAppStore.getState();

const equipe = (id: string) => ({ id, nome: `Equipe ${id}` }) as Equipe;
const parada = (id: string, cidade: string, bairro?: string) =>
  ({
    id,
    cidade: { codigo: cidade, nome: cidade },
    bairro: bairro ? { codigo: bairro, nome: bairro } : undefined,
  }) as Parada;
const metricas = (v: Partial<MetricasRota["violacoes"]> = {}, alertas?: string[]) =>
  ({
    violacoes: { servicos: false, km: false, jornada: false, ...v },
    alertas,
  }) as MetricasRota;

beforeEach(() => useAppStore.setState(inicial, true));

describe("aprovação da programação", () => {
  const base = { previa: null, aprovacao: null, programacao: { data: "2026-12-28" } };

  it("ignora equipe sem parada, mas não a ordem", () => {
    expect(mesmasRotas({ A: ["x", "y"], B: [] }, { A: ["x", "y"] })).toBe(true);
    expect(mesmasRotas({ A: ["x", "y"] }, { A: ["y", "x"] })).toBe(false);
    expect(mesmasRotas({ A: ["x"] }, { B: ["x"] })).toBe(false);
  });

  it("sugestão só vira aprovada quando o planejador aprova", () => {
    expect(situacaoProgramacao({ ...base, rotas: {} })).toBe("vazia");
    expect(situacaoProgramacao({ ...base, rotas: { A: ["x"] } })).toBe("rascunho");
    expect(situacaoProgramacao({ ...base, rotas: { A: ["x"] }, previa: {} })).toBe("sugestao");
  });

  it("mudar o roteiro ou a data depois derruba a aprovação", () => {
    useAppStore.setState({ rotas: { A: ["x", "y"] } });
    st().aprovarProgramacao();
    expect(situacaoProgramacao(st())).toBe("aprovada");
    st().removerAtribuicao(["y"]);
    expect(situacaoProgramacao(st())).toBe("alterada");
    useAppStore.setState({ rotas: { A: ["x", "y"] } });
    expect(situacaoProgramacao(st())).toBe("aprovada");
    st().setProgramacao({ data: "2030-01-01" });
    expect(situacaoProgramacao(st())).toBe("alterada");
  });

  it("a aprovação é guardada e volta ao abrir a programação salva", async () => {
    const m = new Map<string, string>();
    const repo = repositorioLocal({
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, v),
    });
    useAppStore.setState({ rotas: { A: ["x"] } });
    st().aprovarProgramacao();
    const s = st();
    const id = await repo.salvar({
      id: null,
      nome: "Teste",
      data: s.programacao.data,
      cfg: s.cfg,
      equipes: [],
      rotas: s.rotas,
      travadas: {},
      naoAtendidas: [],
      aprovacao: s.aprovacao,
    });
    st().novaProgramacao();
    expect(st().aprovacao).toBeNull();
    st().carregarProgramacao(await repo.carregar(id));
    expect(situacaoProgramacao(st())).toBe("aprovada");
  });
});

describe("conflitos por equipe", () => {
  const roteiros = [
    { equipe: equipe("A"), paradas: [parada("1", "POA", "Centro")], metricas: metricas() },
    { equipe: equipe("B"), paradas: [parada("2", "POA", "Sarandi")], metricas: metricas() },
    { equipe: equipe("C"), paradas: [parada("3", "Canoas")], metricas: metricas({ km: true }) },
  ];

  it("aponta a cidade dividida e respeita a exclusividade por bairro", () => {
    expect(lugaresDivididos(roteiros, {})).toEqual([
      { nome: "POA", equipes: ["A", "B"], visitas: ["1", "2"] },
    ]);
    expect(lugaresDivididos(roteiros, { cidadesPorBairro: ["POA"] })).toEqual([]);
    expect(lugaresDivididos(roteiros, { exclusividadeTerritorio: false })).toEqual([]);
  });

  it("só cruzamento e cidade dividida impedem aprovar; limite apenas avisa", () => {
    const soLimite = conflitosPorEquipe(roteiros, [], { cidadesPorBairro: ["POA"] });
    expect([...soLimite.keys()]).toEqual(["C"]);
    expect(impedeAprovacao(soLimite)).toBe(false);

    const dividida = conflitosPorEquipe(roteiros, [], {});
    expect(dividida.get("A")![0]!.texto).toContain("Equipe B");
    expect(dividida.get("A")![0]!.visitas).toEqual(["1"]);
    expect(impedeAprovacao(dividida)).toBe(true);

    const cruzada = conflitosPorEquipe(
      roteiros,
      [
        {
          equipes: ["A", "C"],
          nomes: ["Equipe A", "Equipe C"],
          visitas: ["1", "3"],
          ponto: { lat: 0, lng: 0 },
        },
      ],
      { cidadesPorBairro: ["POA"] },
    );
    expect(cruzada.get("A")![0]!.texto).toContain("Equipe C");
    expect(impedeAprovacao(cruzada)).toBe(true);
  });
});

describe("desfazer", () => {
  it("volta o roteiro, uma mudança por vez", () => {
    const retrato = (rotas: Record<string, string[]>) => ({
      rotas,
      travadas: {},
      naoAtendidas: [],
      criterioAtivo: null,
      opcaoAlternativa: null,
      previa: null,
      reagendadasClima: [],
    });
    st().guardarHistorico(retrato({}));
    st().guardarHistorico(retrato({ A: ["x"] }));
    useAppStore.setState({ rotas: { A: ["x", "y"] } });
    st().desfazer();
    expect(st().rotas).toEqual({ A: ["x"] });
    st().desfazer();
    expect(st().rotas).toEqual({});
    st().desfazer();
    expect(st().rotas).toEqual({});
  });
});
