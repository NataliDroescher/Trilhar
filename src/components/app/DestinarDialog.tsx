import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { corEquipe, minParaHoraSafe } from "@/lib/domain/format";
import { calcularMetricas, temViolacao } from "@/lib/routing/metrics";
import { atribuirManual } from "@/lib/routing/manual";
import type { Parada } from "@/lib/domain/types";
import { useAtribuicoes, useDistancia, useParadasPorId } from "@/hooks/useRoteiro";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";
import { MetricasEquipe } from "./MetricasEquipe";

export function DestinarDialog({
  aberto,
  onOpenChange,
  ids: idsProp,
}: {
  aberto: boolean;
  onOpenChange: (v: boolean) => void;
  ids?: string[];
}) {
  const selecao = useAppStore((s) => s.selecao);
  const ids = idsProp ?? selecao;
  const equipes = useAppStore((s) => s.equipes);
  const rotas = useAppStore((s) => s.rotas);
  const cfg = useAppStore((s) => s.cfg);
  const atribuir = useAppStore((s) => s.atribuir);
  const limparSelecao = useAppStore((s) => s.limparSelecao);
  const porId = useParadasPorId();
  const dist = useDistancia();
  const atrib = useAtribuicoes();
  const ordenadas = useMemo(
    () => [...equipes].sort((a, b) => Number(b.ativa) - Number(a.ativa)),
    [equipes],
  );
  const [equipeId, setEquipeId] = useState<string>("");

  useEffect(() => {
    if (aberto) {
      const atual = ids.map((id) => atrib.get(id)?.equipeId).find(Boolean);
      setEquipeId(atual ?? ordenadas.find((e) => e.ativa)?.id ?? ordenadas[0]?.id ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  const equipe = equipes.find((e) => e.id === equipeId);
  const previa = useMemo(() => {
    if (!equipe) return null;
    const novas = atribuirManual(rotas, ids, equipe, porId, cfg, dist);
    const paradas = (novas[equipe.id] ?? [])
      .map((id) => porId.get(id))
      .filter((p): p is Parada => !!p);
    const antes = (rotas[equipe.id] ?? [])
      .map((id) => porId.get(id))
      .filter((p): p is Parada => !!p);
    return {
      depois: calcularMetricas(equipe, paradas, cfg, dist),
      antes: calcularMetricas(equipe, antes, cfg, dist),
    };
  }, [equipe, rotas, ids, porId, cfg, dist]);

  const violou = previa ? temViolacao(previa.depois) : false;

  const confirmar = () => {
    if (!equipe) return;
    atribuir(ids, equipe.id);
    if (!idsProp) limparSelecao();
    onOpenChange(false);
    toast.success(`${ids.length} equipamento(s) destinados à ${equipe.nome}`, {
      description: violou
        ? "Atenção: a equipe ultrapassou um limite."
        : "Ordem das paradas reotimizada.",
    });
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Destinar para equipe</DialogTitle>
          <DialogDescription>
            {ids.length} equipamento(s) com todas as suas notas. A ordem das paradas será
            reotimizada e a atribuição fica travada.
          </DialogDescription>
        </DialogHeader>
        <RadioGroup
          value={equipeId}
          onValueChange={setEquipeId}
          className="max-h-56 gap-1.5 overflow-y-auto pr-1"
        >
          {ordenadas.map((e) => (
            <Label
              key={e.id}
              htmlFor={`dest-${e.id}`}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 font-normal",
                equipeId === e.id && "border-primary bg-accent",
              )}
            >
              <RadioGroupItem id={`dest-${e.id}`} value={e.id} />
              <span className="h-3 w-3 rounded-[3px]" style={{ background: corEquipe(e.cor) }} />
              <span className="flex-1 font-medium">{e.nome}</span>
              <span className="tabular text-xs text-muted-foreground">
                {(rotas[e.id] ?? []).length} paradas
              </span>
              {!e.ativa && <span className="text-[11px] text-muted-foreground">(inativa)</span>}
            </Label>
          ))}
        </RadioGroup>
        {equipe && previa && (
          <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
            <div className="text-xs font-medium text-muted-foreground">
              Totais após destinar · fim previsto às{" "}
              <span className="tabular">{minParaHoraSafe(previa.depois.fimMin)}</span>
            </div>
            <MetricasEquipe equipe={equipe} m={previa.depois} />
            {violou && (
              <div className="flex items-start gap-2 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Limite ultrapassado
                  {[
                    previa.depois.violacoes.servicos && "de serviços",
                    previa.depois.violacoes.km && "de KM",
                    previa.depois.violacoes.jornada && "da jornada",
                  ]
                    .filter(Boolean)
                    .join(", ")
                    .replace(/^/, " ")}
                  . Você pode confirmar mesmo assim.
                </span>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            variant={violou ? "destructive" : "default"}
            onClick={confirmar}
            disabled={!equipe || !ids.length}
          >
            {violou ? "Confirmar mesmo assim" : "Confirmar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
