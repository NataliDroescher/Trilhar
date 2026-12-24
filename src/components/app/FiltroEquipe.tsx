import { useMemo, useState } from "react";
import { Check, ChevronDown, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useEquipesVisiveis } from "@/hooks/useEquipesVisiveis";
import { corEquipe } from "@/lib/domain/format";
import { contemSemAcento } from "@/lib/excel/normalize";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

const TODAS = "__todas__";

/** Busca sem diferenciar maiúsculas/minúsculas nem acentos, pelo nome ou código. */
function filtrarItem(valor: string, busca: string): number {
  if (valor === TODAS) return 1;
  return contemSemAcento(valor, busca) ? 1 : 0;
}

/**
 * Menu "Equipes" do cabeçalho: lista das equipes do roteiro para clicar. As equipes clicadas
 * ficam visíveis no mapa (e nas listas); as demais somem. "Todas as equipes" volta a mostrar
 * tudo. É só visualização — não refaz nem altera a roteirização. A lista acompanha o roteiro.
 */
export function FiltroEquipe() {
  const equipes = useAppStore((s) => s.equipes);
  const rotas = useAppStore((s) => s.rotas);
  const setEscolhidas = useAppStore((s) => s.setEquipesVisiveis);
  const visiveis = useEquipesVisiveis();
  const [aberto, setAberto] = useState(false);

  const noRoteiro = useMemo(
    () => equipes.filter((e) => (rotas[e.id]?.length ?? 0) > 0),
    [equipes, rotas],
  );

  /** Clicar marca ou desmarca a equipe (várias ao mesmo tempo). */
  const alternar = (id: string) => {
    const atuais = visiveis ? [...visiveis] : [];
    setEscolhidas(atuais.includes(id) ? atuais.filter((x) => x !== id) : [...atuais, id]);
  };
  const rotulo = visiveis
    ? visiveis.size === 1
      ? (equipes.find((e) => visiveis.has(e.id))?.nome ?? "Equipes")
      : `${visiveis.size} equipes`
    : "Equipes";

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button
          variant="header"
          size="sm"
          aria-label="Escolher equipes visíveis no mapa"
          title="Escolha quais equipes aparecem no mapa"
          className={cn(visiveis && "ring-1 ring-signal")}
        >
          <Users className="h-4 w-4" />
          <span className="hidden max-w-[140px] truncate lg:inline">{rotulo}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0">
        <Command filter={filtrarItem}>
          <CommandInput placeholder="Pesquisar equipe…" />
          <CommandList>
            <CommandEmpty>Nenhuma equipe encontrada.</CommandEmpty>
            <CommandGroup>
              <CommandItem value={TODAS} onSelect={() => setEscolhidas([])}>
                <Check className={cn("h-4 w-4", visiveis ? "opacity-0" : "opacity-100")} />
                Todas as equipes
              </CommandItem>
              {noRoteiro.map((e) => (
                <CommandItem key={e.id} value={`${e.nome} ${e.id}`} onSelect={() => alternar(e.id)}>
                  <Check
                    className={cn("h-4 w-4", visiveis?.has(e.id) ? "opacity-100" : "opacity-0")}
                  />
                  <span
                    className="h-3 w-3 shrink-0 rounded-[3px]"
                    style={{ background: corEquipe(e.cor) }}
                  />
                  <span className="truncate">{e.nome}</span>
                  <span className="tabular ml-auto text-[11px] text-muted-foreground">
                    {rotas[e.id]?.length ?? 0}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            {!noRoteiro.length && (
              <div className="px-3 pb-3 text-xs text-muted-foreground">
                As equipes aparecem aqui quando um roteiro é gerado.
              </div>
            )}
          </CommandList>
        </Command>
        {visiveis && (
          <div className="border-t px-3 py-2 text-[11px] text-muted-foreground">
            {visiveis.size} de {noRoteiro.length} equipe(s) no mapa · clique de novo para tirar
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
