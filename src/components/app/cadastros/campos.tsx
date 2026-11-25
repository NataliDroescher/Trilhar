import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { parseListaCodigoValor, parseNumero } from "@/lib/excel/normalize";
import { cn } from "@/lib/utils";

export const novoId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** {ELETRICA: 3, PODA: 1} → "ELETRICA:3; PODA:1" */
export function mapaParaTexto(m: Record<string, number> | undefined): string {
  return Object.entries(m ?? {})
    .map(([k, v]) => `${k}:${v}`)
    .join("; ");
}

export function textoParaMapa(texto: string, padrao = 1): Record<string, number> {
  return Object.fromEntries(parseListaCodigoValor(texto, padrao).map((x) => [x.codigo, x.valor]));
}

export function Campo({
  rotulo,
  children,
  dica,
  className,
}: {
  rotulo: string;
  children: ReactNode;
  dica?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <label className={cn("block", className)} title={dica}>
      <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">{rotulo}</span>
      {children}
    </label>
  );
}

/** Número opcional: vazio = undefined. */
export function CampoNumero({
  rotulo,
  valor,
  onChange,
  sufixo,
  dica,
  step = 1,
  min = 0,
}: {
  rotulo: string;
  valor: number | undefined;
  onChange: (v: number | undefined) => void;
  sufixo?: string | undefined;
  dica?: string | undefined;
  step?: number;
  min?: number;
}) {
  return (
    <Campo rotulo={rotulo} dica={dica}>
      <div className="relative">
        <Input
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          value={valor ?? ""}
          placeholder="—"
          onChange={(e) => {
            if (e.target.value === "") return onChange(undefined);
            const n = parseNumero(e.target.value);
            if (n !== null && n >= min) onChange(n);
          }}
          className="h-8 pr-10 tabular text-sm"
        />
        {sufixo && (
          <span className="pointer-events-none absolute right-2 top-1.5 text-xs text-muted-foreground">
            {sufixo}
          </span>
        )}
      </div>
    </Campo>
  );
}

/** Texto que só é aplicado ao sair do campo (evita reprocessar a cada tecla). */
export function CampoTexto({
  rotulo,
  valor,
  onCommit,
  placeholder,
  dica,
  className,
}: {
  rotulo: string;
  valor: string;
  onCommit: (v: string) => void;
  placeholder?: string | undefined;
  dica?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <Campo rotulo={rotulo} dica={dica} className={className}>
      <Input
        key={valor}
        defaultValue={valor}
        placeholder={placeholder}
        onBlur={(e) => e.target.value !== valor && onCommit(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="h-8 text-sm"
      />
    </Campo>
  );
}

export function CampoHora({
  rotulo,
  valor,
  onChange,
}: {
  rotulo: string;
  valor: string | undefined;
  onChange: (v: string | undefined) => void;
}) {
  return (
    <Campo rotulo={rotulo}>
      <Input
        type="time"
        value={valor ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="h-8 tabular text-sm"
      />
    </Campo>
  );
}

export const minParaHHMM = (m: number | undefined) =>
  m === undefined
    ? undefined
    : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const HHMMparaMin = (h: string | undefined) => {
  if (!h) return undefined;
  const [a, b] = h.split(":").map(Number);
  return a! * 60 + (b ?? 0);
};
