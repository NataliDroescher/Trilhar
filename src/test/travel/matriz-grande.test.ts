import { describe, expect, it, vi } from "vitest";
import { CONFIG_PADRAO } from "@/lib/domain/types";
import { haversineKm } from "@/lib/routing/distance";
import { matrizCobre, montarViagem, obterMatriz } from "@/lib/travel/cliente";
import { AJUSTES_VAZIOS } from "@/lib/travel/ajustes";
import { cacheEmMemoria, calcularMatriz } from "@/lib/travel/matriz";
import { compactarMatriz, expandirMatriz } from "@/lib/travel/transporte";
import type { TravelTimeProvider } from "@/lib/travel/tipos";

/** Provedor falso: km = linha reta; registra cada requisição. */
function provedorFalso(bloco = 5) {
  const pedidos: number[] = [];
  const p: TravelTimeProvider = {
    id: "ors",
    nome: "falso",
    blocoMaximo: bloco,
    calcular: async (o, d) => {
      pedidos.push(o.length * d.length);
      const km = o.map((a) => d.map((b) => haversineKm(a, b)));
      return { km, min: km.map((l) => l.map((k) => k * 2)) };
    },
  };
  return { p, pedidos };
}

describe("matrizes grandes (estado inteiro)", () => {
  // dois grupos de 10 pontos, ~500 km um do outro
  const norte = Array.from({ length: 10 }, (_, i) => ({ lat: -27.6 + i * 0.01, lng: -52.3 }));
  const sul = Array.from({ length: 10 }, (_, i) => ({ lat: -31.8 + i * 0.01, lng: -52.3 }));

  it("só consulta pares dentro do raio; os distantes ficam para a linha reta", async () => {
    const todos = provedorFalso();
    const comRaio = provedorFalso();
    await calcularMatriz([...sul, ...norte], todos.p, cacheEmMemoria());
    const r = await calcularMatriz([...sul, ...norte], comRaio.p, cacheEmMemoria(), undefined, {
      raioMaxKm: 150,
    });
    expect(comRaio.pedidos.length).toBeLessThan(todos.pedidos.length);
    expect(r.matriz.km[0]![1]).not.toBeNull(); // vizinhos no sul
    expect(r.matriz.km[0]![15]).toBeNull(); // sul → norte: não consultado
    // na consulta do motor, o par distante cai na estimativa em linha reta × fator
    const vd = montarViagem(r.matriz, CONFIG_PADRAO, AJUSTES_VAZIOS, new Date(2026, 10, 30));
    expect(vd.dist(sul[0]!, norte[5]!)).toBeCloseTo(
      haversineKm(sul[0]!, norte[5]!) * CONFIG_PADRAO.fatorCorrecao,
      6,
    );
  });

  it("transporte compacto preserva valores e nulos", () => {
    const m = {
      pontos: [sul[0]!, sul[1]!, norte[0]!],
      km: [
        [0, 1.25, null],
        [1.25, 0, null],
        [null, null, 0],
      ],
      min: [
        [0, 2.5, null],
        [2.5, 0, null],
        [null, null, 0],
      ],
    };
    const c = compactarMatriz(m);
    expect(typeof c.km).toBe("string");
    expect(expandirMatriz(c)).toEqual(m);
  });

  it("falha no servidor vira linha reta leve e não faz o app pedir de novo em loop", async () => {
    const buscar = vi.fn(async () => {
      throw new Error("Server function serialization exceeded its pending output limit");
    });
    const pontos = [...sul, ...norte];
    const md = await obterMatriz(pontos, "ors", CONFIG_PADRAO, buscar);
    expect(md.provedor).toBe("linha_reta");
    expect(md.aviso).toMatch(/Usando linha reta/);
    expect(md.matriz.km).toEqual([]); // não monta N × N na memória
    expect(matrizCobre(md, "ors", pontos)).toBe(true);
    expect(buscar).toHaveBeenCalledTimes(2); // pedido + uma nova tentativa, e só
  });

  it("acima do limite de pontos usa linha reta sem chamar o servidor", async () => {
    const muitos = Array.from({ length: 1600 }, (_, i) => ({ lat: -30 + i * 0.001, lng: -51 }));
    const buscar = vi.fn();
    const md = await obterMatriz(muitos, "ors", CONFIG_PADRAO, buscar);
    expect(buscar).not.toHaveBeenCalled();
    expect(md.aviso).toMatch(/até 1500/);
  });
});
