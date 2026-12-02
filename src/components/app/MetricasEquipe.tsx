import { AlertTriangle } from "lucide-react";
import type { Equipe } from "@/lib/domain/types";
import { fmtDuracao, fmtKm } from "@/lib/domain/format";
import type { MetricasRota } from "@/lib/routing/metrics";
import { cn } from "@/lib/utils";

import { useAppStore } from "@/store/useAppStore";

export function MetricasEquipe({
  equipe,
  m,
  compacto,
}: {
  equipe: Equipe;
  m: MetricasRota;
  compacto?: boolean;
}) {
  const reservaPct = useAppStore((s) => s.cfg.reservaUrgenciaPct ?? 0);
  const reservaMin = (equipe.jornadaHoras * 60 * reservaPct) / 100;
  const itens = [
    {
      rotulo: "Serviços",
      valor: `${m.servicos}`,
      limite: `${equipe.maxServicos}`,
      viol: m.violacoes.servicos,
      pct: m.servicos / Math.max(1, equipe.maxServicos),
    },
    {
      rotulo: "KM",
      valor: fmtKm(m.kmTotal),
      limite: fmtKm(equipe.kmMax),
      viol: m.violacoes.km,
      pct: m.kmTotal / Math.max(1, equipe.kmMax),
    },
    {
      rotulo: "Tempo",
      valor: fmtDuracao(m.tempoTotalMin),
      limite: fmtDuracao(equipe.jornadaHoras * 60 - reservaMin) + (reservaMin ? " (reserva)" : ""),
      viol: m.violacoes.jornada,
      pct: m.tempoTotalMin / Math.max(1, equipe.jornadaHoras * 60 - reservaMin),
    },
  ];
  const esperaMin = Math.max(0, m.tempoTotalMin - m.servicoMin - m.preparoMin - m.deslocamentoMin);
  return (
    <div>
      <div className={cn("grid grid-cols-3 gap-2", compacto && "gap-1.5")}>
        {itens.map((i) => (
          <div
            key={i.rotulo}
            className={cn(
              "rounded-md border bg-background/60 px-2 py-1.5",
              i.viol && "border-destructive/60 bg-destructive/10",
            )}
          >
            <div className="flex items-center gap-1 text-[10.5px] uppercase tracking-wide text-muted-foreground">
              {i.rotulo}
              {i.viol && (
                <AlertTriangle
                  className="h-3 w-3 text-destructive"
                  aria-label="Limite ultrapassado"
                />
              )}
            </div>
            <div className={cn("tabular text-sm font-semibold", i.viol && "text-destructive")}>
              {i.valor}
              <span className="text-[11px] font-normal text-muted-foreground"> / {i.limite}</span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full",
                  i.viol ? "bg-destructive" : i.pct > 0.85 ? "bg-warning" : "bg-primary",
                )}
                style={{ width: `${Math.min(100, i.pct * 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      {/* Composição do tempo de trabalho: serviço × trajeto (× espera por janela/dependência) */}
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
        <span>
          Serviço <b className="tabular text-foreground">{fmtDuracao(m.servicoMin)}</b>
        </span>
        {m.preparoMin > 0 && (
          <span title="Montar a cena: uma vez por equipamento visitado">
            Cena <b className="tabular text-foreground">{fmtDuracao(m.preparoMin)}</b>
          </span>
        )}
        <span>
          Trajeto <b className="tabular text-foreground">{fmtDuracao(m.deslocamentoMin)}</b>
        </span>
        {esperaMin >= 1 && (
          <span>
            Espera <b className="tabular text-foreground">{fmtDuracao(esperaMin)}</b>
          </span>
        )}
        {(m.horaExtraMin ?? 0) >= 1 && (
          <span>
            Hora extra <b className="tabular text-destructive">{fmtDuracao(m.horaExtraMin ?? 0)}</b>
          </span>
        )}
      </div>
    </div>
  );
}
