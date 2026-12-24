import { describe, expect, it } from "vitest";
import type { Equipe } from "@/lib/domain/types";
import { PADRAO_EQUIPE, completarEquipes } from "@/store/useAppStore";

const base = {
  id: "E1",
  nome: "Alfa",
  base: { lat: -30, lng: -51 },
  jornadaHoras: 8,
  ativa: true,
  manual: false,
  cor: 1,
};

describe("equipes salvas por outra versão", () => {
  it("completa os limites que faltam (sem eles a visão Grade quebrava)", () => {
    expect(completarEquipes([base as Equipe])[0]).toMatchObject(PADRAO_EQUIPE);
  });
  it("mantém os limites já definidos, inclusive zero", () => {
    const e = { ...base, maxServicos: 0, kmMax: 300 };
    expect(completarEquipes([e])[0]).toEqual(e);
  });
});
