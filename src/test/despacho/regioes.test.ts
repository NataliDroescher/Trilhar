import { describe, expect, it } from "vitest";
import type { Equipe } from "@/lib/domain/types";
import { agruparPorRegiao } from "@/lib/despacho/regioes";
import { useAppStore } from "@/store/useAppStore";
import { carregarExemplo } from "../helpers/exemplo";

const item = (id: string, regiao?: string, divisao?: string, notas = 1, conflito = false) => ({
  equipe: { id, nome: `Equipe ${id}`, regiao, divisao } as Equipe,
  notas,
  conflito,
});

describe("equipes por região e divisão", () => {
  it("soma notas e conflitos em cada nível, em ordem alfabética e numérica", () => {
    const r = agruparPorRegiao([
      item("10", "DRM", "Norte", 3),
      item("2", "DRM", "Norte", 4, true),
      item("3", "DRM", "Centro", 0),
      item("4", "DRF", "Norte", 5),
    ]);
    expect(r.map((g) => [g.nome, g.notas, g.conflitos])).toEqual([
      ["DRF", 5, 0],
      ["DRM", 7, 1],
    ]);
    expect(r[1]!.divisoes.map((d) => d.nome)).toEqual(["Centro", "Norte"]);
    expect(r[1]!.divisoes[1]!.equipes.map((e) => e.equipe.id)).toEqual(["2", "10"]);
    // divisão de mesmo nome em outra região é outro grupo
    expect(r[0]!.divisoes[0]!.chave).not.toBe(r[1]!.divisoes[1]!.chave);
  });

  it("junta grafias diferentes e deixa quem está sem região por último", () => {
    const r = agruparPorRegiao([item("1"), item("2", "DRM"), item("3", " drm ", "Sul")]);
    expect(r.map((g) => [g.nome, g.equipes.length])).toEqual([
      ["DRM", 2],
      ["Sem região", 1],
    ]);
    expect(r[0]!.divisoes.map((d) => d.nome)).toEqual(["Sul", "Sem divisão"]);
  });

  it("lê as colunas da planilha e atualiza equipes que já estavam salvas", () => {
    const { dataset, diagnostico } = carregarExemplo();
    const alfa = dataset.equipesFonte[0]!;
    expect([alfa.regiao, alfa.divisao]).toEqual(["DRM", "Divisão Norte"]);
    const s = useAppStore.getState();
    const salva = { ...alfa, regiao: "antiga", divisao: undefined, restricoesManuais: true };
    useAppStore.setState({ equipes: [salva as unknown as Equipe] });
    s.setDados(dataset, diagnostico, { tipo: "exemplo", nome: "x" } as never);
    const e = useAppStore.getState().equipes.find((x) => x.id === alfa.id)!;
    expect([e.regiao, e.divisao]).toEqual(["DRM", "Divisão Norte"]);
  });
});
