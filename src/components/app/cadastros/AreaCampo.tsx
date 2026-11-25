import { Circle, Pentagon, Spline } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Area } from "@/lib/travel/geometria";
import { useAppStore, type AlvoDesenho } from "@/store/useAppStore";

export function descreverArea(a: Area | null): string {
  if (!a) return "Todas as regiões";
  if (a.tipo === "circulo")
    return `Círculo de ${a.raioKm.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} km em ${a.centro.lat.toFixed(4)}, ${a.centro.lng.toFixed(4)}`;
  if (a.tipo === "poligono") return `Polígono com ${a.pontos.length} vértices`;
  return `Via com ${a.pontos.length} pontos · largura ${a.larguraM} m`;
}

/** Mostra a área e permite desenhá-la no mapa (o diálogo fecha durante o desenho e reabre depois). */
export function AreaCampo({
  area,
  alvo,
  permitirTodas,
  onLimpar,
}: {
  area: Area | null;
  alvo: Omit<AlvoDesenho, "tipo">;
  permitirTodas?: boolean;
  onLimpar?: () => void;
}) {
  const iniciar = useAppStore((s) => s.iniciarDesenho);
  return (
    <div className="space-y-1">
      <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Área</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={area ? "text-xs" : "text-xs text-muted-foreground"}>
          {area || permitirTodas ? descreverArea(area) : "Desenhe a área no mapa"}
        </span>
        <div className="ml-auto flex gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2"
            onClick={() => iniciar({ ...alvo, tipo: "circulo" })}
            title="Desenhar círculo"
          >
            <Circle className="h-3.5 w-3.5" /> Círculo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2"
            onClick={() => iniciar({ ...alvo, tipo: "poligono" })}
            title="Desenhar polígono"
          >
            <Pentagon className="h-3.5 w-3.5" /> Polígono
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2"
            onClick={() => iniciar({ ...alvo, tipo: "via" })}
            title="Desenhar via (rua/estrada)"
          >
            <Spline className="h-3.5 w-3.5" /> Via
          </Button>
          {permitirTodas && area && onLimpar && (
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={onLimpar}>
              Todas
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
