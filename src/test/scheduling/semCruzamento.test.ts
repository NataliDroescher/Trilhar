import { describe, expect, it } from "vitest";
import {
  CONFIG_PADRAO,
  type Equipe,
  type LatLng,
  type Parada,
  type Rotas,
} from "@/lib/domain/types";
import {
  contatoSegmentos,
  criarProjecao,
  envoltoriaConvexa,
  segmentosSeCruzam,
} from "@/lib/geometria/plano";
import { compararPolilinhas, montarPolilinha } from "@/lib/geometria/polilinhas";
import { provedorLinhaReta } from "@/lib/routing/distance";
import { programar, PERFIS } from "@/lib/scheduling";
import { analisarRuas, repararCruzamentosRuas } from "@/lib/scheduling/cruzamentoRuas";
import { detectarConflitos, validarSemCruzamento } from "@/lib/scheduling/semCruzamento";
import { carregarExemplo, equipesExemplo } from "../helpers/exemplo";
import { medirPlano } from "../helpers/medidas";
import { ctxTeste, distTeste, equipe, parada } from "../helpers/fabricas";

const p = (x: number, y: number) => ({ x, y });

describe("segmentosSeCruzam (orientação + colineares)", () => {
  it("cruzamento, toque, sobreposição e afastados", () => {
    expect(contatoSegmentos(p(0, 0), p(2, 2), p(0, 2), p(2, 0))).toBe("cruzamento");
    expect(contatoSegmentos(p(0, 0), p(1, 1), p(1, 1), p(2, 0))).toBe("toque"); // ponta comum
    expect(contatoSegmentos(p(0, 0), p(2, 0), p(1, 0), p(1, 1))).toBe("toque"); // ponta no meio
    expect(contatoSegmentos(p(0, 0), p(2, 0), p(1, 0), p(3, 0))).toBe("sobreposicao");
    expect(contatoSegmentos(p(0, 0), p(1, 0), p(1, 0), p(2, 0))).toBe("toque"); // colineares encostados
    expect(contatoSegmentos(p(0, 0), p(1, 0), p(2, 0), p(3, 0))).toBe("nenhum"); // colineares afastados
    expect(contatoSegmentos(p(0, 0), p(1, 0), p(0, 1), p(1, 1))).toBe("nenhum"); // paralelos
    expect(segmentosSeCruzam(p(0, 0), p(2, 2), p(0, 2), p(2, 0))).toBe(true);
    expect(segmentosSeCruzam(p(0, 0), p(1, 0), p(0, 1), p(1, 1))).toBe(false);
  });

  it("envoltória convexa", () => {
    const h = envoltoriaConvexa([p(0, 0), p(2, 0), p(1, 1), p(2, 2), p(0, 2), p(1, 0)]);
    expect(h).toEqual([p(0, 0), p(2, 0), p(2, 2), p(0, 2)]);
  });
});

describe("validação final (linha reta)", () => {
  const porId = (ps: Parada[]) => new Map(ps.map((x) => [x.id, x]));
  const contatos = (rotas: Rotas, eqs: Equipe[], ps: Parada[], retornar = false) =>
    medirPlano({ rotas, equipes: eqs, porId: porId(ps), retornar, dist: distTeste });

  it("rota que cruza a si mesma é desembaraçada (2-opt), sem perder paradas", () => {
    const ps = [parada("A", 0.02, 0.02), parada("B", 0.02, 0), parada("C", 0, 0.02)];
    const e = equipe("E", 0, 0);
    const rotas = { E: ["A", "B", "C"] };
    expect(contatos(rotas, [e], ps, true).autoCruzamentos).toBeGreaterThan(0);
    const r = validarSemCruzamento({
      rotas,
      naoAtendidas: [],
      equipes: [e],
      paradas: porId(ps),
      travadas: new Set(),
      ctx: ctxTeste({ retornarBase: true }),
    });
    expect([...r.rotas["E"]!].sort()).toEqual(["A", "B", "C"]);
    expect(contatos(r.rotas, [e], ps, true).autoCruzamentos).toBe(0);
    expect(r.autoCruzamentos).toEqual([]);
  });

  it("2-opt*: troca as caudas das duas rotas e desfaz o cruzamento (menos km)", () => {
    // N sai de (−0.05, 0) e vai até (0.05, 0.01); S sai de (0, −0.05) e vai até (0.01, 0.05)
    const ps = [parada("n1", 0.05, 0.01), parada("s1", 0.01, 0.05)];
    const eqs = [equipe("N", -0.05, 0), equipe("S", 0, -0.05)];
    const rotas = { N: ["n1"], S: ["s1"] };
    expect(contatos(rotas, eqs, ps).cruzamentosEntreEquipes).toBe(1);
    const kmAntes = contatos(rotas, eqs, ps).kmTotal;
    const r = validarSemCruzamento({
      rotas,
      naoAtendidas: [],
      equipes: eqs,
      paradas: porId(ps),
      travadas: new Set(),
      ctx: ctxTeste(),
    });
    expect(r.conflitos).toEqual([]);
    expect(contatos(r.rotas, eqs, ps).cruzamentosEntreEquipes).toBe(0);
    expect(contatos(r.rotas, eqs, ps).kmTotal).toBeLessThan(kmAntes);
    expect(Object.values(r.rotas).flat().sort()).toEqual(["n1", "s1"]);
  });

  it("sem reparo possível (travadas), NÃO entrega em silêncio: devolve o conflito com equipes, notas e ponto", () => {
    const ps = [parada("n1", 0.05, 0), parada("s1", 0, 0.05)];
    const eqs = [equipe("N", -0.05, 0), equipe("S", 0, -0.05)];
    const r = validarSemCruzamento({
      rotas: { N: ["n1"], S: ["s1"] },
      naoAtendidas: [],
      equipes: eqs,
      paradas: porId(ps),
      travadas: new Set(["n1", "s1"]),
      ctx: ctxTeste(),
    });
    expect(r.rotas).toEqual({ N: ["n1"], S: ["s1"] });
    expect(r.conflitos).toHaveLength(1);
    const c = r.conflitos[0]!;
    expect(c.equipes).toEqual(["N", "S"]);
    expect(c.visitas.sort()).toEqual(["n1", "s1"]);
    expect(c.tipo).toBe("cruzamento");
    expect(c.ponto.lat).toBeCloseTo(0, 6);
    expect(c.ponto.lng).toBeCloseTo(0, 6);
    // a detecção pura (usada no mapa) vê o mesmo conflito
    expect(
      detectarConflitos({ rotas: r.rotas, equipes: eqs, paradas: porId(ps), retornar: false })
        .conflitos,
    ).toHaveLength(1);
  });

  it("mesma base: encostar só na base não é conflito; sair juntas na mesma direção é", () => {
    const ps = [parada("a", 0.02, 0), parada("b", 0, 0.02), parada("c", 0.04, 0)];
    const eqs = [equipe("A", 0, 0), equipe("B", 0, 0)];
    const base = { equipes: eqs, paradas: porId(ps), retornar: true };
    expect(detectarConflitos({ ...base, rotas: { A: ["a"], B: ["b"] } }).conflitos).toEqual([]);
    const mesmoRumo = detectarConflitos({ ...base, rotas: { A: ["a"], B: ["c"] } }).conflitos;
    expect(mesmoRumo.length).toBeGreaterThan(0);
    expect(mesmoRumo[0]!.tipo).toBe("sobreposicao");
  });

  it("no exemplo completo, nenhum perfil deixa rotas cruzadas e nada some", () => {
    const { dataset } = carregarExemplo();
    const porIdEx = porId(dataset.paradas);
    const equipes = equipesExemplo();
    const dist = provedorLinhaReta(CONFIG_PADRAO.fatorCorrecao).distanciaKm;
    for (const estrita of [false, true])
      for (const perfil of PERFIS) {
        const cfg = {
          ...CONFIG_PADRAO,
          perfilId: perfil.id,
          retornarBase: true,
          ordemEstritaPrioridade: estrita,
        };
        const r = programar({ paradas: dataset.paradas, equipes, fixas: {}, cfg, dist });
        const m = medirPlano({ rotas: r.rotas, equipes, porId: porIdEx, retornar: true, dist });
        expect(m.cruzamentosEntreEquipes).toBe(0);
        expect(r.conflitos).toEqual([]);
        const atribuidas = Object.values(r.rotas).flat();
        expect(atribuidas.length + r.naoAtendidas.length).toBe(dataset.paradas.length);
      }
  });
});

describe("modo rota pelas ruas: polilinhas reais", () => {
  const proj = criarProjecao(-30);
  const ll = (lat: number, lng: number): LatLng => ({ lat: -30 + lat, lng: -51 + lng });
  const linha = (...pts: [number, number][]) =>
    montarPolilinha([pts.map(([a, b]) => ll(a, b))], proj);

  it("atravessar a rua da outra equipe é CRUZAMENTO", () => {
    const a = linha([0, -0.01], [0, 0.01]);
    const b = linha([-0.01, 0], [0.01, 0]);
    const r = compararPolilinhas(a, b);
    expect(r.cruzamentos).toHaveLength(1);
    expect(r.cruzamentos[0]!.ponto.lat).toBeCloseTo(-30, 5);
  });

  it("passar pelo mesmo cruzamento (vértice comum) em direções diferentes também é CRUZAMENTO", () => {
    const a = linha([0, -0.01], [0, 0], [0, 0.01]);
    const b = linha([-0.01, 0], [0, 0], [0.01, 0]);
    expect(compararPolilinhas(a, b).cruzamentos).toHaveLength(1);
  });

  it("seguir juntas pela mesma avenida e se separar do mesmo lado é TRECHO COMPARTILHADO", () => {
    // as duas saem da mesma base pela mesma avenida (0 → 0.01 de longitude) e depois se separam
    // para o mesmo lado (norte), sem uma atravessar a outra
    const a = linha([0, 0], [0, 0.005], [0, 0.01], [0.01, 0.02]);
    const b = linha([0, 0], [0, 0.005], [0, 0.01], [0.01, 0.012]);
    const r = compararPolilinhas(a, b);
    expect(r.cruzamentos).toEqual([]);
    expect(r.compartilhadoKm).toBeGreaterThan(0.9);
  });

  it("entrar na avenida por um lado e sair pelo outro é CRUZAMENTO (mesmo com trecho compartilhado)", () => {
    const a = linha([-0.01, 0.005], [0, 0.005], [0, 0.01], [0.01, 0.01]);
    const b = linha([0, 0], [0, 0.005], [0, 0.01], [0, 0.02]);
    const r = compararPolilinhas(a, b);
    expect(r.cruzamentos).toHaveLength(1);
    expect(r.compartilhadoKm).toBeGreaterThan(0.4);
  });

  it("encostar e voltar para o mesmo lado não é cruzamento", () => {
    const a = linha([-0.01, -0.01], [0, 0], [-0.01, 0.01]);
    const b = linha([0, -0.02], [0, 0.02]);
    expect(compararPolilinhas(a, b).cruzamentos).toEqual([]);
  });

  it("reparo: move a nota da fronteira para a vizinha e pede de novo só o traçado de quem mudou", async () => {
    // traçado fictício = linha reta entre os pontos (o reparo não depende do provedor)
    const pedidos: LatLng[][] = [];
    const obterTracado = async (pontos: LatLng[]) => {
      pedidos.push(pontos);
      return pontos;
    };
    const ps = [parada("n1", 0.05, 0.01), parada("s1", 0.01, 0.05)];
    const eqs = [equipe("N", -0.05, 0), equipe("S", 0, -0.05)];
    const r = await repararCruzamentosRuas({
      rotas: { N: ["n1"], S: ["s1"] },
      equipes: eqs,
      paradas: new Map(ps.map((x) => [x.id, x])),
      travadas: new Set(),
      ctx: ctxTeste(),
      obterTracado,
    });
    expect(r.conflitos).toEqual([]);
    expect(r.tentativas.some((t) => t.endsWith("resolvido"))).toBe(true);
    expect(Object.values(r.rotas).flat().sort()).toEqual(["n1", "s1"]);
    expect(pedidos.length).toBeLessThanOrEqual(2 + 2 * r.tentativas.length);
  });

  it("sem como resolver: marca o conflito com o ponto exato", async () => {
    const ps = [parada("n1", 0.05, 0), parada("s1", 0, 0.05)];
    const eqs = [equipe("N", -0.05, 0), equipe("S", 0, -0.05)];
    const r = await repararCruzamentosRuas({
      rotas: { N: ["n1"], S: ["s1"] },
      equipes: eqs,
      paradas: new Map(ps.map((x) => [x.id, x])),
      travadas: new Set(["n1", "s1"]),
      ctx: ctxTeste(),
      obterTracado: async (pontos) => pontos,
    });
    expect(r.conflitos).toHaveLength(1);
    expect(r.conflitos[0]!.ponto.lat).toBeCloseTo(0, 4);
    expect(r.conflitos[0]!.visitas.sort()).toEqual(["n1", "s1"]);
    // a análise pura (usada no mapa) dá o mesmo resultado
    const tracados = new Map([
      ["N", { trechos: [[eqs[0]!.base, ps[0]!]] }],
      ["S", { trechos: [[eqs[1]!.base, ps[1]!]] }],
    ]);
    expect(analisarRuas({ tracados, rotas: r.rotas, equipes: eqs }).conflitos).toHaveLength(1);
  });
});
