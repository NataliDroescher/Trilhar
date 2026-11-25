import { Check, Loader2, Route, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRoteirizarRegiao } from "@/hooks/useRoteirizarRegiao";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";

/**
 * Barra que aparece no mapa quando há equipamentos selecionados (região marcada com retângulo,
 * polígono ou Ctrl+clique): um clique roteiriza a seleção para as equipes mais próximas.
 */
export function BarraSelecao() {
  const selecao = useAppStore((s) => s.selecao);
  const previa = useAppStore((s) => s.previa);
  const limpar = useAppStore((s) => s.limparSelecao);
  const { roteirizar, rodando } = useRoteirizarRegiao();
  if (!selecao.length || previa) return null;
  return (
    <div className="mapa-controle-escuro absolute bottom-3 left-1/2 z-[520] flex -translate-x-1/2 items-center gap-2 rounded-xl border px-3 py-2 text-xs shadow-float">
      <span className="font-semibold">{selecao.length} equipamento(s) selecionado(s)</span>
      <Button
        size="sm"
        onClick={() => void roteirizar()}
        disabled={rodando}
        title="Distribui para as equipes mais próximas, P1 primeiro, sem passar da jornada"
      >
        {rodando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Route className="h-4 w-4" />}{" "}
        Roteirizar seleção
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={limpar}
        title="Limpar seleção"
        aria-label="Limpar seleção"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

/** Prévia da roteirização da região: confirmar mantém; descartar volta ao plano anterior. */
export function BannerPrevia({ compacto }: { compacto?: boolean }) {
  const previa = useAppStore((s) => s.previa);
  const rotas = useAppStore((s) => s.rotas);
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const confirmar = useAppStore((s) => s.confirmarPrevia);
  const descartar = useAppStore((s) => s.descartarPrevia);
  if (!previa) return null;
  const ids = new Set(previa.ids);
  const atribuidas = Object.values(rotas)
    .flat()
    .filter((id) => ids.has(id)).length;
  const sem = naoAtendidas.filter((n) => ids.has(n.idEquipamento)).length;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 text-xs",
        compacto
          ? "border-b bg-primary/10 px-4 py-2"
          : "mapa-controle-escuro absolute left-1/2 top-3 z-[520] w-max max-w-[calc(100%-7rem)] -translate-x-1/2 rounded-xl border px-3 py-2 shadow-float",
      )}
    >
      <span>
        <b>Prévia</b> · {atribuidas} de {previa.ids.length} distribuídos
        {sem ? ` · ${sem} sem atribuição` : ""} · edite se precisar
      </span>
      <Button size="sm" onClick={confirmar}>
        <Check className="h-4 w-4" /> Confirmar
      </Button>
      <Button size="sm" variant="ghost" onClick={descartar}>
        <Undo2 className="h-4 w-4" /> Descartar
      </Button>
    </div>
  );
}
