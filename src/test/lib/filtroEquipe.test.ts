import { describe, expect, it } from "vitest";
import { contemSemAcento } from "@/lib/excel/normalize";
import { equipesVisiveisEfetivas } from "@/store/useAppStore";

describe("menu Equipes (equipes visíveis no mapa)", () => {
  it("pesquisa sem diferenciar maiúsculas/minúsculas nem acentos, por nome ou código", () => {
    expect(contemSemAcento("Equipe São João EQP07", "sao joao")).toBe(true);
    expect(contemSemAcento("Equipe São João EQP07", "SÃO")).toBe(true);
    expect(contemSemAcento("Equipe São João EQP07", "eqp07")).toBe(true);
    expect(contemSemAcento("Equipe Alfa EQP01", "bravo")).toBe(false);
    expect(contemSemAcento("Equipe Alfa", "")).toBe(true);
  });

  it("várias equipes ao mesmo tempo; só as que estão no roteiro; nenhuma = todas", () => {
    const rotas = { A: ["x", "y"], B: ["z"], C: [] };
    expect(equipesVisiveisEfetivas([], rotas)).toBeNull();
    expect([...equipesVisiveisEfetivas(["A", "B"], rotas)!]).toEqual(["A", "B"]);
    expect([...equipesVisiveisEfetivas(["A", "C", "D"], rotas)!]).toEqual(["A"]);
    expect(equipesVisiveisEfetivas(["C", "D"], rotas)).toBeNull(); // saíram do roteiro
  });
});
