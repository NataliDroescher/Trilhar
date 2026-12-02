import { describe, expect, it } from "vitest";
import type { Configuracao, Equipe, Parada } from "@/lib/domain/types";
import { haversineKm, provedorLinhaReta } from "@/lib/routing/distance";
import { calcularMetricas, minParaHora } from "@/lib/routing/metrics";
import { distanciaRota, otimizarOrdem } from "@/lib/routing/optimize";
import { roteirizar } from "@/lib/routing/autoAssign";

const cfg: Configuracao = { fatorCorrecao: 1, velocidadeKmh: 30, horaInicio: "08:00", retornarBase: false };
const dist = provedorLinhaReta(1).distanciaKm;

// ~1,11 km por 0,01 grau de latitude
function parada(id: string, lat: number, lng: number, prioridade = 4, tempoMin = 30, notas = 1): Parada {
  return {
    id,
    descricao: id,
    endereco: "",
    lat,
    lng,
    prioridade,
    tempoMin,
    dataMaisAntiga: null,
    notas: Array.from({ length: notas }, (_, i) => ({
      id: `${id}-N${i}`,
      idEquipamento: id,
      tipoServico: "X",
      dataAbertura: null,
      status: "Pendente",
      prioridade,
      prazoDias: null,
      tempoMin: tempoMin / notas,
    })),
  };
}

function equipe(id: string, lat: number, lng: number, over: Partial<Equipe> = {}): Equipe {
  return { id, nome: id, base: { lat, lng }, jornadaHoras: 8, ativa: true, maxServicos: 10, kmMax: 100, cor: 1, manual: false, ...over };
}

describe("distâncias", () => {
  it("Haversine: 1 grau de latitude ≈ 111,2 km", () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111.19, 1);
  });
  it("aplica o fator de correção padrão 1,3", () => {
    const a = { lat: -22.9, lng: -47.06 };
    const b = { lat: -22.8, lng: -47.06 };
    expect(provedorLinhaReta(1.3).distanciaKm(a, b)).toBeCloseTo(haversineKm(a, b) * 1.3, 6);
  });
});

describe("métricas da rota", () => {
  it("calcula chegada com deslocamento a 30 km/h a partir das 08:00", () => {
    const e = equipe("A", 0, 0);
    const p = parada("P1", 0.1349, 0, 4, 30); // ~15 km → 30 min
    const m = calcularMetricas(e, [p], cfg, dist);
    expect(minParaHora(m.trechos[0]!.chegadaMin)).toBe("08:30");
    expect(minParaHora(m.fimMin)).toBe("09:00");
  });
  it("conta serviços por nota e aponta violações", () => {
    const e = equipe("A", 0, 0, { maxServicos: 2, kmMax: 5, jornadaHoras: 1 });
    const m = calcularMetricas(e, [parada("P1", 0.1, 0, 4, 90, 3)], cfg, dist);
    expect(m.servicos).toBe(3);
    expect(m.violacoes).toEqual({ servicos: true, km: true, jornada: true });
  });
  it("inclui a volta à base quando configurado", () => {
    const e = equipe("A", 0, 0);
    const p = parada("P1", 0.1, 0);
    const ida = calcularMetricas(e, [p], cfg, dist).kmTotal;
    const idaVolta = calcularMetricas(e, [p], { ...cfg, retornarBase: true }, dist).kmTotal;
    expect(idaVolta).toBeCloseTo(ida * 2, 6);
  });
});

describe("ordem das paradas", () => {
  it("vizinho mais próximo + 2-opt evita zigue-zague", () => {
    const base = { lat: 0, lng: 0 };
    const ps = [parada("C", 0.03, 0), parada("A", 0.01, 0), parada("D", 0.04, 0), parada("B", 0.02, 0)];
    const ordem = otimizarOrdem(base, ps, dist);
    expect(ordem.map((p) => p.id)).toEqual(["A", "B", "C", "D"]);
  });
  it("prioridade 1 entra antes quando o desvio é pequeno", () => {
    const base = { lat: 0, lng: 0 };
    // urgente fica um pouco para o lado oposto
    const ps = [parada("U", -0.005, 0, 1), parada("A", 0.01, 0), parada("B", 0.02, 0)];
    const ordem = otimizarOrdem(base, ps, dist);
    expect(ordem[0]!.id).toBe("U");
  });
  it("não sacrifica muito km por prioridade", () => {
    const base = { lat: 0, lng: 0 };
    const ps = [parada("A", 0.01, 0), parada("B", 0.02, 0), parada("U", 0.5, 0, 1)];
    const ordem = otimizarOrdem(base, ps, dist);
    expect(ordem.map((p) => p.id)).toEqual(["A", "B", "U"]);
    expect(distanciaRota(base, ordem, dist, false)).toBeCloseTo(haversineKm(base, ps[2]!), 3);
  });
});

describe("roteirização automática", () => {
  it("respeita o máximo de serviços e informa o motivo", () => {
    const e = equipe("A", 0, 0, { maxServicos: 2 });
    const ps = [parada("P1", 0.01, 0), parada("P2", 0.02, 0), parada("P3", 0.03, 0)];
    const r = roteirizar({ paradas: ps, equipes: [e], fixas: {}, cfg, dist });
    expect(r.rotas["A"]).toHaveLength(2);
    expect(r.naoAtendidas).toMatchObject([{ idEquipamento: expect.any(String), motivo: "Limite de serviços" }]);
  });
  it("respeita o KM máximo", () => {
    const e = equipe("A", 0, 0, { kmMax: 5 });
    const r = roteirizar({ paradas: [parada("Perto", 0.02, 0), parada("Longe", 0.3, 0)], equipes: [e], fixas: {}, cfg, dist });
    expect(r.rotas["A"]).toEqual(["Perto"]);
    expect(r.naoAtendidas).toMatchObject([{ idEquipamento: "Longe", motivo: "Limite de KM" }]);
  });
  it("respeita a jornada (serviço + deslocamento)", () => {
    const e = equipe("A", 0, 0, { jornadaHoras: 2 });
    const ps = [parada("P1", 0.01, 0, 4, 60), parada("P2", 0.011, 0, 4, 60)];
    const r = roteirizar({ paradas: ps, equipes: [e], fixas: {}, cfg, dist });
    expect(r.rotas["A"]).toHaveLength(1);
    expect(r.naoAtendidas[0]!.motivo).toBe("Jornada");
  });
  it("prioridade mais alta tem preferência de entrada", () => {
    const e = equipe("A", 0, 0, { maxServicos: 1 });
    const r = roteirizar({ paradas: [parada("Baixa", 0.01, 0, 4), parada("Alta", 0.05, 0, 1)], equipes: [e], fixas: {}, cfg, dist });
    expect(r.rotas["A"]).toEqual(["Alta"]);
  });
  it("distribui por proximidade entre equipes", () => {
    const norte = equipe("N", 1, 0);
    const sul = equipe("S", -1, 0);
    const ps = [parada("n1", 1.01, 0), parada("n2", 1.02, 0), parada("s1", -1.01, 0), parada("s2", -1.02, 0)];
    const r = roteirizar({ paradas: ps, equipes: [norte, sul], fixas: {}, cfg, dist });
    expect([...(r.rotas["N"] ?? [])].sort()).toEqual(["n1", "n2"]);
    expect([...(r.rotas["S"] ?? [])].sort()).toEqual(["s1", "s2"]);
  });
  it("mantém paradas travadas na equipe e roteiriza o restante", () => {
    const a = equipe("A", 0, 0);
    const b = equipe("B", 0.02, 0);
    const travada = parada("T", 0.021, 0);
    const r = roteirizar({ paradas: [parada("X", 0.019, 0)], equipes: [a, b], fixas: { A: [travada] }, cfg, dist });
    expect(r.rotas["A"]).toContain("T");
  });
});
