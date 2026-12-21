import { useCallback, useState } from "react";
import { toast } from "sonner";
import { aplicarRequisitosPorTipo } from "@/lib/excel/visitas";
import { aplicarLocalizacao } from "@/lib/territorio/localizador";
import { programar } from "@/lib/scheduling";
import { criarContexto } from "@/lib/scheduling/contexto";
import { roteirizarRegiao } from "@/lib/scheduling/roteirizarRegiao";
import { detectarConflitos } from "@/lib/scheduling/semCruzamento";
import { folgaPorSla } from "@/lib/travel/ajustes";
import { dataLocal, matrizCobre, montarViagem, obterMatriz } from "@/lib/travel/cliente";
import { buscarMatrizServidor } from "@/lib/travel/viagem.functions";
import { carregarPrevisao } from "@/lib/weather/cliente";
import { previsaoClimaFn } from "@/lib/weather/clima.functions";
import { climaDaPrevisao } from "@/lib/weather/previsao";
import { provedorEfetivo, useAppStore } from "@/store/useAppStore";
import { avisarCruzamentos, conferirPelasRuas } from "./conferirCruzamentos";

/**
 * Roteiriza os equipamentos selecionados (região marcada no mapa) e abre a prévia (sem aplicar).
 * `numEquipes` = quantas equipes atendem a região (ausente/0 = todas as disponíveis).
 */
export function useRoteirizarRegiao() {
  const [rodando, setRodando] = useState(false);

  const roteirizar = useCallback(async (numEquipes?: number) => {
    const s = useAppStore.getState();
    if (!s.dataset || !s.selecao.length) return;
    if (!s.equipes.length) {
      toast.error("Nenhuma equipe cadastrada", {
        description: "Carregue equipes.xlsx ou cadastre em Equipes.",
      });
      return;
    }
    setRodando(true);
    s.setCarregando(`Roteirizando ${s.selecao.length} equipamento(s)…`);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const paradas = aplicarLocalizacao(
        aplicarRequisitosPorTipo(s.dataset.paradas, s.requisitosTipo),
        s.localizacoes,
      );
      const porId = new Map(paradas.map((p) => [p.id, p]));
      const escolhidos = new Set(s.selecao);
      const selecionadas = paradas.filter((p) => escolhidos.has(p.id));

      // Distâncias reais (cache) e previsão do tempo do dia, como na roteirização completa.
      const provedor = provedorEfetivo(s);
      const usadas = s.equipes.filter((e) => e.ativa).length
        ? s.equipes.filter((e) => e.ativa)
        : s.equipes;
      const pontos = [
        ...usadas.map((e) => e.base),
        ...paradas.filter(
          (p) => escolhidos.has(p.id) || Object.values(s.rotas).some((r) => r.includes(p.id)),
        ),
      ];
      let matriz = s.matrizViagem?.matriz ?? null;
      if (provedor !== "linha_reta" && !matrizCobre(s.matrizViagem, provedor, pontos)) {
        const md = await obterMatriz(pontos, provedor, s.cfg, buscarMatrizServidor);
        if (md.aviso) toast.warning("Tempo de viagem", { description: md.aviso });
        matriz = md.matriz;
      }
      const vd = montarViagem(matriz, s.cfg, s.ajustesViagem, dataLocal(s.programacao.data));
      const previsao = await carregarPrevisao(paradas, s.programacao.data, s.previsaoClima, (p) =>
        previsaoClimaFn({ data: p }),
      ).catch(() => null);
      if (previsao !== s.previsaoClima) s.setPrevisaoClima(previsao);

      const clima = climaDaPrevisao(previsao);
      const folgaViagem = folgaPorSla(s.ajustesViagem.folgaSla, new Date());
      const dataPlano = dataLocal(s.programacao.data);
      const r = roteirizarRegiao({
        selecionadas,
        equipes: s.equipes,
        rotasAtuais: s.rotas,
        paradasPorId: porId,
        cfg: s.cfg,
        dist: vd.dist,
        viagem: vd.viagem,
        clima,
        folgaViagem,
        dataPlano,
        numEquipes,
      });
      // Modo ruas: confere o plano inteiro pelas ruas; só as notas novas podem mudar de equipe.
      if (provedor !== "linha_reta") s.setCarregando("Conferindo cruzamentos pelas ruas…");
      const novasIds = new Set(r.distribuidas);
      const plano = { ...s.rotas, ...r.rotas };
      const ruas = await conferirPelasRuas({
        provedor,
        rotas: plano,
        equipes: s.equipes,
        paradas: porId,
        travadas: new Set(
          Object.values(plano)
            .flat()
            .filter((id) => !novasIds.has(id)),
        ),
        ctx: criarContexto({ ...s.cfg, perfilId: "prioridade" }, vd.dist, {
          viagem: vd.viagem,
          clima,
          folgaViagem,
          dataPlano,
        }),
        reprogramar: (eqs, visitas, fixas, ajustePesos) =>
          programar({
            paradas: visitas,
            equipes: eqs,
            fixas,
            cfg: { ...s.cfg, perfilId: "prioridade" },
            dist: vd.dist,
            viagem: vd.viagem,
            clima,
            folgaViagem,
            dataPlano,
            ajustePesos,
          }).rotas,
      });
      if (ruas) for (const [eq, ids] of Object.entries(ruas.rotas)) r.rotas[eq] = ids;
      const conflitos = ruas
        ? r.conflitos
        : detectarConflitos({
            rotas: { ...s.rotas, ...r.rotas },
            equipes: s.equipes,
            paradas: porId,
            retornar: s.cfg.retornarBase,
          }).conflitos;
      avisarCruzamentos({ conflitos, ruas });
      // Não aplica: abre a prévia para o planejador escolher o que entra e em que ordem.
      const novas = new Set(r.distribuidas);
      const rotas: typeof r.rotas = {};
      for (const [eq, ids] of Object.entries(r.rotas))
        if (ids.some((id) => novas.has(id))) rotas[eq] = ids;
      if (r.distribuidas.length)
        useAppStore.getState().setPropostaRegiao({
          rotas,
          novas: r.distribuidas,
          naoAtendidas: r.naoAtendidas,
          jaRoteirizadas: r.jaRoteirizadas,
        });
      else
        toast.info("Nada novo para roteirizar", {
          description: `Os ${r.jaRoteirizadas.length} equipamento(s) selecionados já estão no roteiro.`,
        });
    } catch (e) {
      console.error(e);
      toast.error("Falha ao roteirizar a região", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setRodando(false);
      useAppStore.getState().setCarregando(null);
    }
  }, []);

  return { roteirizar, rodando };
}
