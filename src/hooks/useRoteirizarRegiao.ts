import { useCallback, useState } from "react";
import { toast } from "sonner";
import { aplicarRequisitosPorTipo } from "@/lib/excel/visitas";
import { roteirizarRegiao } from "@/lib/scheduling/roteirizarRegiao";
import { folgaPorSla } from "@/lib/travel/ajustes";
import { dataLocal, montarViagem, obterMatriz } from "@/lib/travel/cliente";
import { matrizViagemFn } from "@/lib/travel/viagem.functions";
import { carregarPrevisao } from "@/lib/weather/cliente";
import { previsaoClimaFn } from "@/lib/weather/clima.functions";
import { climaDaPrevisao } from "@/lib/weather/previsao";
import { provedorEfetivo, useAppStore } from "@/store/useAppStore";

/** Roteiriza os equipamentos selecionados (região marcada no mapa) e mostra como prévia. */
export function useRoteirizarRegiao() {
  const [rodando, setRodando] = useState(false);

  const roteirizar = useCallback(async () => {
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
      const paradas = aplicarRequisitosPorTipo(s.dataset.paradas, s.requisitosTipo);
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
      if (provedor !== "linha_reta") {
        const md = await obterMatriz(pontos, provedor, s.cfg, (p) => matrizViagemFn({ data: p }));
        if (md.aviso) toast.warning("Tempo de viagem", { description: md.aviso });
        matriz = md.matriz;
      }
      const vd = montarViagem(matriz, s.cfg, s.ajustesViagem, dataLocal(s.programacao.data));
      const previsao = await carregarPrevisao(paradas, s.programacao.data, s.previsaoClima, (p) =>
        previsaoClimaFn({ data: p }),
      ).catch(() => null);
      if (previsao !== s.previsaoClima) s.setPrevisaoClima(previsao);

      const r = roteirizarRegiao({
        selecionadas,
        equipes: s.equipes,
        rotasAtuais: s.rotas,
        paradasPorId: porId,
        cfg: s.cfg,
        dist: vd.dist,
        viagem: vd.viagem,
        clima: climaDaPrevisao(previsao),
        folgaViagem: folgaPorSla(s.ajustesViagem.folgaSla, new Date()),
        dataPlano: dataLocal(s.programacao.data),
      });
      useAppStore.getState().aplicarPrevia(r.rotas, r.naoAtendidas, r.distribuidas);
      const atribuidas = r.distribuidas.length - r.naoAtendidas.length;
      const equipesComNovas = Object.entries(r.rotas).filter(([, ids]) =>
        ids.some((id) => r.distribuidas.includes(id)),
      ).length;
      toast.success(
        `Prévia: ${atribuidas} de ${r.distribuidas.length} equipamento(s) distribuídos em ${equipesComNovas} equipe(s)`,
        {
          description: [
            r.naoAtendidas.length
              ? `${r.naoAtendidas.length} sem atribuição (jornada ou outra restrição)`
              : "",
            r.jaRoteirizadas.length
              ? `${r.jaRoteirizadas.length} já estavam roteirizados e foram mantidos`
              : "",
            "Confira, edite se precisar e confirme.",
          ]
            .filter(Boolean)
            .join(" · "),
        },
      );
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
