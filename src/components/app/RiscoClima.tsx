import { useMemo, useState } from "react";
import { CloudLightning } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useContextoMotor, useParadasPorId } from "@/hooks/useRoteiro";
import {
  avaliarRiscoClimatico,
  proporReagendamento,
  type PropostaReagendamento,
} from "@/lib/weather/risco";
import { useAppStore } from "@/store/useAppStore";

/**
 * Notas já atribuídas que ficaram em risco com a previsão atual. O planejador vê a proposta de
 * reagendamento (que mexe o mínimo no plano) e decide aplicar ou não.
 */
export function RiscoClima() {
  const rotas = useAppStore((s) => s.rotas);
  const equipes = useAppStore((s) => s.equipes);
  const cfg = useAppStore((s) => s.cfg);
  const aplicar = useAppStore((s) => s.aplicarReagendamentoClima);
  const porId = useParadasPorId();
  const ctx = useContextoMotor();
  const [proposta, setProposta] = useState<PropostaReagendamento | null>(null);

  const comRota = useMemo(
    () => equipes.filter((e) => (rotas[e.id]?.length ?? 0) > 0),
    [equipes, rotas],
  );
  const riscos = useMemo(
    () => avaliarRiscoClimatico(rotas, porId, comRota, ctx),
    [rotas, porId, comRota, ctx],
  );
  const nomeEquipe = (id: string | null) =>
    id ? (equipes.find((e) => e.id === id)?.nome ?? id) : "sem atribuição";

  if (!riscos.length) return null;

  const propor = () => {
    const p = proporReagendamento({
      rotas,
      paradas: porId,
      equipes: comRota,
      riscos,
      cfg,
      dist: ctx.dist,
      ctx,
    });
    setProposta(p);
  };
  const confirmar = () => {
    if (!proposta) return;
    aplicar(
      proposta.rotas,
      proposta.naoAtendidas,
      proposta.movimentos.map((m) => m.visitaId),
    );
    const semLugar = proposta.movimentos.filter((m) => !m.para).length;
    toast.success("Reagendamento por clima aplicado", {
      description: `${proposta.movimentos.length - semLugar} reagendada(s)${semLugar ? ` · ${semLugar} sem horário possível hoje` : ""}`,
    });
    setProposta(null);
  };

  return (
    <div className="border-b bg-destructive/5 px-4 py-3 text-xs">
      <div className="flex items-center gap-2 font-semibold text-destructive">
        <CloudLightning className="h-4 w-4" /> {riscos.length} nota(s) em risco pela previsão do
        tempo
      </div>
      <ul className="mt-1.5 space-y-0.5">
        {riscos.map((r) => (
          <li key={r.visitaId}>
            <b className="tabular">{r.visitaId}</b> · {nomeEquipe(r.equipeId)} —{" "}
            {r.mensagem.replace(/^.*?Previsão/, "Previsão")}
          </li>
        ))}
      </ul>
      {!proposta ? (
        <Button size="sm" className="mt-2" onClick={propor}>
          Propor reagendamento
        </Button>
      ) : (
        <div className="mt-2 rounded-md border bg-background p-2">
          <p className="font-semibold">
            Proposta (as demais notas não mudam de equipe nem de ordem):
          </p>
          <ul className="mt-1 space-y-0.5">
            {proposta.movimentos.map((m) => (
              <li key={m.visitaId}>
                <b className="tabular">{m.visitaId}</b>:{" "}
                {m.para === null
                  ? "sem horário com clima aceitável hoje — fica sem atribuição"
                  : m.para === m.de
                    ? `mesma equipe (${nomeEquipe(m.para)}), outro horário`
                    : `${nomeEquipe(m.de)} → ${nomeEquipe(m.para)}`}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={confirmar}>
              Aplicar
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setProposta(null)}>
              Descartar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
