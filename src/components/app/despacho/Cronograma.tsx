import { useMemo } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { Lock, PanelBottomClose, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { classePrioridade, corEquipe, fmtDuracao, minParaHoraSafe } from "@/lib/domain/format";
import type { Parada } from "@/lib/domain/types";
import type { ConflitoEquipe } from "@/lib/despacho/conflitos";
import type { Trecho } from "@/lib/routing/metrics";
import { useConflitos } from "@/hooks/useDespacho";
import { useEquipesVisiveis } from "@/hooks/useEquipesVisiveis";
import { useRoteiros, type RoteiroEquipe } from "@/hooks/useRoteiro";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";

const COR_BLOCO = {
  p1: "bg-p1 text-destructive-foreground",
  p2: "bg-p2 text-foreground dark:text-background",
  p3: "bg-p3 text-foreground dark:text-background",
  p4: "bg-p4 text-destructive-foreground",
};
const COLUNA = "w-[190px]";

interface Escala {
  de: number;
  ate: number;
}
const pct = (min: number, e: Escala) =>
  Math.min(100, Math.max(0, ((min - e.de) / (e.ate - e.de)) * 100));

/** Programação por horário: uma linha por equipe. Soltar uma nota na linha atribui à equipe. */
export function Cronograma({ podeRecolher }: { podeRecolher?: boolean }) {
  const roteiros = useRoteiros();
  const conflitos = useConflitos();
  const soConflitos = useAppStore((s) => s.soConflitos);
  const setSoConflitos = useAppStore((s) => s.setSoConflitos);
  const setPainel = useAppStore((s) => s.setPainel);
  const filtro = useEquipesVisiveis();
  // "Só com conflito" mostra todas as equipes com conflito, mesmo as fora do menu Equipes.
  const linhas = roteiros.filter((r) =>
    soConflitos
      ? conflitos.has(r.equipe.id)
      : filtro
        ? filtro.has(r.equipe.id)
        : r.paradas.length || r.equipe.ativa,
  );

  const escala = useMemo<Escala>(() => {
    const lista = roteiros.filter((r) => r.paradas.length || r.equipe.ativa);
    const inicio = Math.min(8 * 60, ...lista.map((r) => r.metricas.inicioMin));
    const fim = Math.max(
      17 * 60,
      ...lista.map((r) =>
        Math.max(r.metricas.fimMin, r.metricas.inicioMin + r.equipe.jornadaHoras * 60),
      ),
    );
    return { de: Math.floor(inicio / 60) * 60, ate: Math.ceil(fim / 60) * 60 };
  }, [roteiros]);
  const horas = Array.from(
    { length: Math.floor((escala.ate - escala.de) / 60) },
    (_, i) => escala.de + i * 60,
  );

  return (
    <section
      aria-label="Programação por equipe"
      className="flex h-full min-h-0 flex-col bg-card text-xs"
    >
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="min-w-[640px]">
          <div className="sticky top-0 z-20 flex h-9 items-center border-b bg-muted">
            <label
              className={cn(
                "sticky left-0 z-10 flex h-full shrink-0 cursor-pointer items-center gap-2 border-r bg-muted px-3",
                COLUNA,
              )}
            >
              <Checkbox
                checked={soConflitos}
                onCheckedChange={(v) => setSoConflitos(v === true)}
                aria-label="Mostrar só equipes com conflito"
              />
              Só com conflito ({conflitos.size})
            </label>
            <div className="relative mr-3 h-full flex-1">
              {horas.map((h) => (
                <span
                  key={h}
                  className="tabular absolute top-1/2 -translate-y-1/2 pl-1 text-[11px] text-muted-foreground"
                  style={{ left: `${pct(h, escala)}%` }}
                >
                  {(h / 60) % 24}h
                </span>
              ))}
            </div>
            {podeRecolher && (
              <Button
                variant="ghost"
                size="icon"
                className="sticky right-1 h-7 w-7 bg-muted"
                aria-label="Recolher programação"
                title="Recolher programação"
                onClick={() => setPainel("cronograma", false)}
              >
                <PanelBottomClose className="h-4 w-4" />
              </Button>
            )}
          </div>
          {linhas.map((r) => (
            <Linha
              key={r.equipe.id}
              roteiro={r}
              conflitos={conflitos.get(r.equipe.id)}
              escala={escala}
              horas={horas}
            />
          ))}
        </div>
        {!linhas.length && (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            {soConflitos ? "Nenhuma equipe com conflito." : "Nenhuma equipe ativa."}
            {soConflitos && (
              <Button variant="link" size="sm" onClick={() => setSoConflitos(false)}>
                Ver todas as equipes
              </Button>
            )}
          </p>
        )}
      </div>
    </section>
  );
}

function Linha({
  roteiro,
  conflitos,
  escala,
  horas,
}: {
  roteiro: RoteiroEquipe;
  conflitos: ConflitoEquipe[] | undefined;
  escala: Escala;
  horas: number[];
}) {
  const { equipe, paradas, metricas: m } = roteiro;
  const setDetalhe = useAppStore((s) => s.setDetalhe);
  const aberta = useAppStore((s) => s.detalhe?.tipo === "equipe" && s.detalhe.id === equipe.id);
  const { setNodeRef, isOver } = useDroppable({
    id: `equipe:${equipe.id}`,
    data: { equipeId: equipe.id },
  });
  const jornada = equipe.jornadaHoras * 60;
  const uso = Math.round((m.tempoTotalMin / Math.max(1, jornada)) * 100);
  const emConflito = new Set(conflitos?.flatMap((c) => c.visitas));
  const fundo = isOver ? "bg-accent" : aberta ? "bg-muted" : "bg-card";
  return (
    <div
      ref={setNodeRef}
      data-equipe={equipe.id}
      className={cn(
        "flex h-11 border-b border-border/60",
        fundo,
        isOver && "outline outline-2 -outline-offset-2 outline-primary",
      )}
    >
      <button
        className={cn(
          "sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r px-3 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          COLUNA,
          fundo,
        )}
        style={{ boxShadow: `inset 4px 0 0 ${corEquipe(equipe.cor)}` }}
        onClick={() => setDetalhe({ tipo: "equipe", id: equipe.id })}
        title={conflitos?.map((c) => c.texto).join("\n")}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{equipe.nome}</span>
          <span className="tabular block text-[11px] text-muted-foreground">
            {m.servicos} nota{m.servicos === 1 ? "" : "s"} · {uso}% da jornada
          </span>
        </span>
        {conflitos && (
          <span className="flex shrink-0 items-center gap-0.5 font-semibold text-destructive">
            <TriangleAlert className="h-3.5 w-3.5" />
            <span className="tabular">{conflitos.length}</span>
            <span className="sr-only">conflito(s)</span>
          </span>
        )}
      </button>
      <div className="relative mr-3 flex-1">
        {horas.map((h) => (
          <span
            key={h}
            aria-hidden
            className="absolute inset-y-0 w-px bg-border/60"
            style={{ left: `${pct(h, escala)}%` }}
          />
        ))}
        {paradas.length > 0 && (
          <span
            aria-hidden
            className="absolute top-1/2 h-px bg-muted-foreground/60"
            style={{
              left: `${pct(m.inicioMin, escala)}%`,
              width: `${pct(m.fimMin, escala) - pct(m.inicioMin, escala)}%`,
            }}
          />
        )}
        <span
          aria-hidden
          title="Fim da jornada"
          className="absolute inset-y-0 border-l-2 border-dashed border-muted-foreground/50"
          style={{ left: `${pct(m.inicioMin + jornada, escala)}%` }}
        />
        {paradas.map((p, i) => {
          const t = m.trechos[i];
          return t ? (
            <Bloco
              key={p.id}
              parada={p}
              trecho={t}
              escala={escala}
              conflito={emConflito.has(p.id)}
            />
          ) : null;
        })}
        {!paradas.length && (
          <span className="absolute inset-y-0 left-3 flex items-center text-muted-foreground">
            Sem notas. Arraste uma nota para cá.
          </span>
        )}
      </div>
    </div>
  );
}

function Bloco({
  parada: p,
  trecho: t,
  escala,
  conflito,
}: {
  parada: Parada;
  trecho: Trecho;
  escala: Escala;
  conflito: boolean;
}) {
  const focar = useAppStore((s) => s.focar);
  const travada = useAppStore((s) => !!s.travadas[p.id]);
  const aberta = useAppStore((s) => s.detalhe?.tipo === "nota" && s.detalhe.id === p.id);
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `bloco:${p.id}`,
    data: { visita: p.id },
  });
  const inicio = t.inicioServicoMin ?? t.chegadaMin;
  const rotulo = `P${p.prioridade} · ${p.id} · ${minParaHoraSafe(inicio)} às ${minParaHoraSafe(t.saidaMin)} (${fmtDuracao(t.saidaMin - inicio)})`;
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      onClick={() => focar(p.id)}
      title={`${rotulo}\n${p.endereco}${conflito ? "\nEm conflito" : ""}`}
      aria-label={`${rotulo}${conflito ? ", em conflito" : ""}`}
      className={cn(
        "absolute top-1/2 flex h-7 -translate-y-1/2 cursor-grab items-center justify-center gap-0.5 overflow-hidden rounded-md text-[11px] font-bold shadow-sm ring-offset-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        COR_BLOCO[classePrioridade(p.prioridade)],
        conflito && "ring-2 ring-destructive ring-offset-2",
        aberta && "ring-2 ring-foreground ring-offset-2",
        isDragging && "opacity-40",
      )}
      style={{
        left: `${pct(inicio, escala)}%`,
        width: `max(8px, calc(${pct(t.saidaMin, escala) - pct(inicio, escala)}% - 3px))`,
      }}
    >
      {travada && <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden />}P{p.prioridade}
    </button>
  );
}
