/**
 * Testes de caracterização: congelam o resultado das duas regras ("prioridade" e
 * "menor_roteiro") sobre as planilhas de exemplo.
 *
 * - `roteirizar` sem regiões: a distribuição original (base mais próxima), congelada.
 * - motor novo (`programar`): desde 2026-12-01 as notas são divididas em regiões convexas
 *   (rotas de equipes diferentes nunca se cruzam). O resultado foi regravado de propósito e
 *   precisa ficar sem nenhum conflito.
 */
import { describe, expect, it } from "vitest";
import { CONFIG_PADRAO, type Parada } from "@/lib/domain/types";
import { provedorLinhaReta } from "@/lib/routing/distance";
import { roteirizar } from "@/lib/routing/autoAssign";
import { atribuirManual } from "@/lib/routing/manual";
import { otimizarOrdem } from "@/lib/routing/optimize";
import { programar } from "@/lib/scheduling";
import { carregarExemplo, equipesExemplo } from "../helpers/exemplo";

const { dataset } = carregarExemplo();
// Regras originais, sem o tempo de montar a cena (que é uma entrada nova, testada à parte).
const cfg = { ...CONFIG_PADRAO, tempoPreparoMin: 0 };
const dist = provedorLinhaReta(cfg.fatorCorrecao).distanciaKm;

const cenarios = [
  { nome: "padrão (5 equipes, 10 serviços, 120 km)", equipes: () => equipesExemplo() },
  {
    nome: "capacidade apertada (6 serviços, 40 km)",
    equipes: () => equipesExemplo({ maxServicos: 6, kmMax: 40 }),
  },
  { nome: "jornada curta (3 h)", equipes: () => equipesExemplo({ jornadaHoras: 3 }) },
  { nome: "duas equipes", equipes: () => equipesExemplo().slice(0, 2) },
];

describe("caracterização das regras atuais (exemplo Porto Alegre)", () => {
  it("o exemplo continua com o mesmo volume", () => {
    expect(dataset.paradas.length).toMatchSnapshot();
    expect(dataset.equipesFonte.length).toBe(5);
  });

  for (const c of cenarios) {
    for (const criterio of ["prioridade", "menor_roteiro"] as const) {
      it(`${criterio} · ${c.nome}`, () => {
        const r = roteirizar({
          paradas: dataset.paradas,
          equipes: c.equipes(),
          fixas: {},
          cfg,
          dist,
          criterio,
        });
        expect(r).toMatchSnapshot();
      });
    }
  }

  it("respeita paradas travadas", () => {
    const equipes = equipesExemplo();
    const fixas: Record<string, Parada[]> = { [equipes[0]!.id]: dataset.paradas.slice(0, 3) };
    const r = roteirizar({ paradas: dataset.paradas.slice(3), equipes, fixas, cfg, dist });
    expect(r).toMatchSnapshot();
  });

  it("retorno à base altera a ordem de forma estável", () => {
    const r = roteirizar({
      paradas: dataset.paradas,
      equipes: equipesExemplo(),
      fixas: {},
      cfg: { ...cfg, retornarBase: true },
      dist,
    });
    expect(r).toMatchSnapshot();
  });

  for (const c of cenarios) {
    for (const criterio of ["prioridade", "menor_roteiro"] as const) {
      it(`motor novo, perfil ${criterio} (regiões sem cruzamento) · ${c.nome}`, () => {
        const equipes = c.equipes();
        const novo = programar({
          paradas: dataset.paradas,
          equipes,
          fixas: {},
          cfg: { ...cfg, perfilId: criterio },
          dist,
        });
        expect(novo.conflitos).toEqual([]);
        expect(novo.alertas).toEqual([]);
        expect({ rotas: novo.rotas, naoAtendidas: novo.naoAtendidas }).toMatchSnapshot();
      });
    }
  }

  it("motor novo com travadas: as travadas ficam na equipe", () => {
    const equipes = equipesExemplo();
    const fixas: Record<string, Parada[]> = { [equipes[0]!.id]: dataset.paradas.slice(0, 3) };
    const novo = programar({ paradas: dataset.paradas.slice(3), equipes, fixas, cfg, dist });
    for (const p of fixas[equipes[0]!.id]!) expect(novo.rotas[equipes[0]!.id]).toContain(p.id);
    expect({ rotas: novo.rotas, naoAtendidas: novo.naoAtendidas }).toMatchSnapshot();
  });

  it("otimizarOrdem e atribuirManual", () => {
    const e = equipesExemplo()[0]!;
    const lista = dataset.paradas.slice(0, 12);
    expect(otimizarOrdem(e.base, lista, dist).map((p) => p.id)).toMatchSnapshot();
    const porId = new Map(dataset.paradas.map((p) => [p.id, p]));
    expect(
      atribuirManual(
        {},
        lista.map((p) => p.id),
        e,
        porId,
        cfg,
        dist,
      ),
    ).toMatchSnapshot();
  });
});
