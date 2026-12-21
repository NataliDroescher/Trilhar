/**
 * Conjuntos reais do projeto: planilhas de exemplo (Porto Alegre), o cenário do RS com 5.000
 * equipamentos (public/exemplo-rs, gerado por scripts/gerar-cenario-rs.mjs) e, se existir na
 * máquina, a simulação do RS (dados/simulacao-rs, gerada por scripts/gerar-simulacao-rs.mjs — fora do git).
 * Em todos os perfis: zero cruzamentos entre equipes, nenhum auto-cruzamento, nenhum conflito
 * e toda nota atribuída ou com motivo.
 *
 * Para ver o relatório (km, carga por equipe): RELATORIO=caminho.txt npx vitest run conjuntosReais
 */
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIG_PADRAO } from "@/lib/domain/types";
import { provedorLinhaReta } from "@/lib/routing/distance";
import { programar, PERFIS } from "@/lib/scheduling";
import { carregarExemplo, equipesExemplo } from "../helpers/exemplo";
import { medirPlano, resumoMedida } from "../helpers/medidas";

const relatorio = process.env["RELATORIO"];
if (relatorio) writeFileSync(relatorio, "");

const conjuntos = [
  { nome: "exemplo (Porto Alegre)", pasta: "public/exemplo" },
  { nome: "simulação RS", pasta: "dados/simulacao-rs" },
  { nome: "cenário RS (5.000 equipamentos)", pasta: "public/exemplo-rs" },
].filter((c) => existsSync(path.resolve(__dirname, "../../..", c.pasta, "equipes.xlsx")));

describe.each(conjuntos)("$nome", ({ nome, pasta }) => {
  const { dataset } = carregarExemplo(pasta);
  const equipes = equipesExemplo({}, pasta);
  const porId = new Map(dataset.paradas.map((p) => [p.id, p]));
  const dist = provedorLinhaReta(CONFIG_PADRAO.fatorCorrecao).distanciaKm;

  for (const retornarBase of [false, true])
    for (const perfil of PERFIS)
      it(`${perfil.id}${retornarBase ? " · volta à base" : ""}`, () => {
        const cfg = { ...CONFIG_PADRAO, perfilId: perfil.id, retornarBase };
        const t0 = performance.now();
        const r = programar({ paradas: dataset.paradas, equipes, fixas: {}, cfg, dist });
        const ms = performance.now() - t0;
        const m = medirPlano({
          rotas: r.rotas,
          naoAtendidas: r.naoAtendidas,
          equipes,
          porId,
          retornar: retornarBase,
          dist,
          preparoMin: cfg.tempoPreparoMin,
        });
        expect(r.conflitos).toEqual([]);
        expect(m.cruzamentosEntreEquipes).toBe(0);
        expect(m.autoCruzamentos).toBe(0);
        const atribuidas = Object.values(r.rotas).flat();
        expect(new Set(atribuidas).size).toBe(atribuidas.length);
        expect(atribuidas.length + r.naoAtendidas.length).toBe(dataset.paradas.length);
        expect(r.naoAtendidas.every((n) => n.motivo.length > 0)).toBe(true);
        if (relatorio) {
          const motivos: Record<string, number> = {};
          r.naoAtendidas.forEach((n) => (motivos[n.motivo] = (motivos[n.motivo] ?? 0) + 1));
          appendFileSync(
            relatorio,
            `${resumoMedida(`${nome} · ${perfil.id}${retornarBase ? " · volta à base" : ""} · ${Math.round(ms)} ms`, m)}\n` +
              `   divisão: ${r.particao.metodo} · desvio de carga das regiões ${Math.round(r.particao.desvioMax * 100)}%` +
              ` · motivos ${JSON.stringify(motivos)}\n` +
              r.particao.avisos.map((a) => `   aviso: ${a}\n`).join("") +
              "\n",
          );
        }
      });
});
