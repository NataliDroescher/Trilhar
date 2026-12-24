import { CloudRain, Siren, TriangleAlert, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConflitos, useVisitasComChuva } from "@/hooks/useDespacho";
import { useAtribuicoes, useParadas } from "@/hooks/useRoteiro";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";

/** O que precisa da atenção do planejador; cada aviso leva direto às notas ou equipes. */
export function BarraAvisos() {
  const paradas = useParadas();
  const atrib = useAtribuicoes();
  const conflitos = useConflitos();
  const chuva = useVisitasComChuva();
  const setFiltros = useAppStore((s) => s.setFiltros);
  const setEquipesVisiveis = useAppStore((s) => s.setEquipesVisiveis);
  const setListaEsquerda = useAppStore((s) => s.setListaEsquerda);
  const setRecorte = useAppStore((s) => s.setRecorte);
  const setPainel = useAppStore((s) => s.setPainel);
  const setDetalhe = useAppStore((s) => s.setDetalhe);
  const setSoConflitos = useAppStore((s) => s.setSoConflitos);
  const podeDesfazer = useAppStore((s) => s.historico.length > 0);
  const desfazer = useAppStore((s) => s.desfazer);
  const p1 = paradas.filter((p) => p.prioridade <= 1 && !atrib.has(p.id)).map((p) => p.id);

  const verNotas = (rotulo: string, ids: string[]) => {
    setFiltros({ prioridades: [], tipo: null, status: "todos", busca: "" });
    // O aviso vale para todas as equipes: com o menu Equipes ligado a lista sairia incompleta.
    setEquipesVisiveis([]);
    setRecorte({ rotulo, ids });
    setListaEsquerda("notas");
    setPainel("notas", true);
  };

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-3 py-1.5 text-xs">
      <span className="font-semibold">Precisa de você</span>
      <Aviso
        icone={Siren}
        n={p1.length}
        texto="P1 sem equipe"
        grave
        onClick={() => verNotas("P1 sem equipe", p1)}
      />
      <Aviso
        icone={TriangleAlert}
        n={conflitos.size}
        texto="com conflito"
        grave
        onClick={() => {
          setDetalhe(null);
          setPainel("detalhes", true);
          setSoConflitos(true);
          setPainel("cronograma", true);
        }}
      />
      <Aviso
        icone={CloudRain}
        n={chuva.length}
        texto="com chuva"
        onClick={() => verNotas("com chuva", chuva)}
      />
      <Button
        variant="outline"
        size="sm"
        className="ml-auto h-7 text-xs"
        disabled={!podeDesfazer}
        onClick={desfazer}
        title="Desfazer a última mudança no roteiro"
      >
        <Undo2 className="h-3.5 w-3.5" /> Desfazer
      </Button>
    </div>
  );
}

function Aviso({
  icone: Icone,
  n,
  texto,
  grave,
  onClick,
}: {
  icone: typeof Siren;
  n: number;
  texto: string;
  grave?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={!n}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-md border px-2 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !n && "text-muted-foreground",
        n > 0 && grave && "border-destructive/40 bg-destructive/10 hover:bg-destructive/20",
        n > 0 && !grave && "border-primary/40 bg-primary/10 hover:bg-primary/20",
      )}
    >
      <Icone
        className={cn("h-3.5 w-3.5", n > 0 && (grave ? "text-destructive" : "text-primary"))}
      />
      <b className="tabular">{n}</b> {texto}
    </button>
  );
}
