import { cn } from "@/lib/utils";
import { classePrioridade } from "@/lib/domain/format";

const estilos = {
  p1: "bg-p1 text-destructive-foreground",
  p2: "bg-p2 text-foreground dark:text-background",
  p3: "bg-p3 text-foreground dark:text-background",
  p4: "bg-p4 text-destructive-foreground",
};

export function PrioridadeBadge({
  prioridade,
  className,
}: {
  prioridade: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 tabular text-[10.5px] font-bold",
        estilos[classePrioridade(prioridade)],
        className,
      )}
      title={`Prioridade ${prioridade}`}
    >
      P{prioridade}
    </span>
  );
}

export function EquipeChip({
  nome,
  cor,
  className,
}: {
  nome: string;
  cor: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium",
        className,
      )}
    >
      <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: cor }} />
      <span className="truncate">{nome}</span>
    </span>
  );
}
