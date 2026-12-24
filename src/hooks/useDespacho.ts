import { useEffect, useMemo } from "react";
import { situacaoProgramacao } from "@/lib/despacho/aprovacao";
import { conflitosPorEquipe } from "@/lib/despacho/conflitos";
import { LIMIARES_CHUVA_PADRAO } from "@/lib/weather/regras";
import { avaliarAvisosClima, avaliarRiscoClimatico } from "@/lib/weather/risco";
import { useAppStore } from "@/store/useAppStore";
import { useContextoMotor, useParadasPorId, useRoteiros } from "./useRoteiro";

/** Conflitos da programação em tela, por equipe (vazio = nenhuma equipe com conflito). */
export function useConflitos() {
  const roteiros = useRoteiros();
  const cruzamentos = useAppStore((s) => s.cruzamentos);
  const cfg = useAppStore((s) => s.cfg);
  return useMemo(
    () => conflitosPorEquipe(roteiros, cruzamentos, cfg),
    [roteiros, cruzamentos, cfg],
  );
}

/** Visitas com algum aviso de chuva: programadas em risco e as barradas pela previsão. */
export function useVisitasComChuva(): string[] {
  const rotas = useAppStore((s) => s.rotas);
  const equipes = useAppStore((s) => s.equipes);
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const limiares = useAppStore((s) => s.cfg.alertaChuva) ?? LIMIARES_CHUVA_PADRAO;
  const porId = useParadasPorId();
  const ctx = useContextoMotor();
  return useMemo(() => {
    const comRota = equipes.filter((e) => (rotas[e.id]?.length ?? 0) > 0);
    return [
      ...new Set([
        ...avaliarRiscoClimatico(rotas, porId, comRota, ctx).map((r) => r.visitaId),
        ...avaliarAvisosClima(rotas, porId, comRota, ctx, limiares).map((a) => a.visitaId),
        ...naoAtendidas
          .filter((n) => n.motivo === "Restrição climática")
          .map((n) => n.idEquipamento),
      ]),
    ];
  }, [rotas, equipes, naoAtendidas, limiares, porId, ctx]);
}

export function useSituacao() {
  const rotas = useAppStore((s) => s.rotas);
  const previa = useAppStore((s) => s.previa);
  const aprovacao = useAppStore((s) => s.aprovacao);
  const programacao = useAppStore((s) => s.programacao);
  return useMemo(
    () => situacaoProgramacao({ rotas, previa, aprovacao, programacao }),
    [rotas, previa, aprovacao, programacao],
  );
}

/**
 * Guarda o roteiro anterior a cada mudança, para o botão Desfazer. Trocar de programação, de
 * equipes ou recarregar o rascunho não conta como mudança de roteiro.
 */
export function useHistoricoRoteiro(): void {
  useEffect(
    () =>
      useAppStore.subscribe((s, antes) => {
        if (s.rotas === antes.rotas || !useAppStore.persist.hasHydrated()) return;
        // Desfazer, abrir ou criar programação já cuidam do próprio histórico.
        if (s.historico !== antes.historico) return;
        if (s.equipes !== antes.equipes) {
          if (s.historico.length) useAppStore.setState({ historico: [] });
          return;
        }
        s.guardarHistorico({
          rotas: antes.rotas,
          travadas: antes.travadas,
          naoAtendidas: antes.naoAtendidas,
          criterioAtivo: antes.criterioAtivo,
          opcaoAlternativa: antes.opcaoAlternativa,
          previa: antes.previa,
          reagendadasClima: antes.reagendadasClima,
        });
      }),
    [],
  );
}
