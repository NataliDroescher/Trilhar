import { PanelLeftClose } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAppStore, type ListaEsquerda } from "@/store/useAppStore";
import { PainelNotas } from "../PainelNotas";
import { PainelRegioes } from "./PainelRegioes";

const LISTAS: { id: ListaEsquerda; nome: string }[] = [
  { id: "notas", nome: "Notas" },
  { id: "regioes", nome: "Por região" },
];

/** Painel da esquerda: lista de notas ou as equipes do roteiro por região. */
export function PainelEsquerdo({ recolher }: { recolher?: () => void }) {
  const lista = useAppStore((s) => s.listaEsquerda);
  const setLista = useAppStore((s) => s.setListaEsquerda);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-4">
        <div
          role="group"
          aria-label="Lista da esquerda"
          className="flex flex-1 rounded-lg bg-muted p-0.5"
        >
          {LISTAS.map((l) => (
            <button
              key={l.id}
              aria-pressed={lista === l.id}
              onClick={() => setLista(l.id)}
              className={cn(
                "h-7 flex-1 rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                lista === l.id
                  ? "bg-background text-foreground shadow"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {l.nome}
            </button>
          ))}
        </div>
        {recolher && (
          <Button
            variant="ghost"
            size="icon"
            className="-mr-2 h-8 w-8"
            aria-label="Recolher painel"
            title="Recolher painel"
            onClick={recolher}
          >
            <PanelLeftClose className="h-4 w-4" />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {lista === "notas" ? <PainelNotas /> : <PainelRegioes />}
      </div>
    </div>
  );
}
