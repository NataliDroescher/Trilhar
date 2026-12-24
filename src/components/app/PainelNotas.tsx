import { useMemo, useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import { GripVertical, PanelLeftClose, Search, Send, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Equipe, Parada } from "@/lib/domain/types";
import { corEquipe, fmtDuracao } from "@/lib/domain/format";
import { useAtribuicoes } from "@/hooks/useRoteiro";
import { useParadasFiltradas } from "@/hooks/useParadasFiltradas";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";
import { EquipeChip, PrioridadeBadge } from "./PrioridadeBadge";
import { DestinarDialog } from "./DestinarDialog";

const LIMITE_LISTA = 400;

export function PainelNotas({ recolher }: { recolher?: () => void }) {
  const dataset = useAppStore((s) => s.dataset);
  const filtros = useAppStore((s) => s.filtros);
  const recorte = useAppStore((s) => s.recorte);
  const setRecorte = useAppStore((s) => s.setRecorte);
  const setFiltros = useAppStore((s) => s.setFiltros);
  const selecao = useAppStore((s) => s.selecao);
  const definirSelecao = useAppStore((s) => s.definirSelecao);
  const limparSelecao = useAppStore((s) => s.limparSelecao);
  const removerAtribuicao = useAppStore((s) => s.removerAtribuicao);
  const equipes = useAppStore((s) => s.equipes);
  const atrib = useAtribuicoes();
  const filtradas = useParadasFiltradas();
  const [destinarAberto, setDestinarAberto] = useState(false);
  const selSet = useMemo(() => new Set(selecao), [selecao]);
  const equipesPorId = useMemo(() => new Map(equipes.map((e) => [e.id, e])), [equipes]);

  const contadores = useMemo(() => {
    const ps = dataset?.paradas ?? [];
    const c = { total: 0, nao: 0, p: [0, 0, 0, 0] };
    for (const p of ps) {
      for (const n of p.notas) {
        c.total++;
        c.p[Math.min(4, Math.max(1, n.prioridade)) - 1]! += 1;
        if (!atrib.has(p.id)) c.nao++;
      }
    }
    return c;
  }, [dataset, atrib]);

  const todosFiltradosSelecionados =
    filtradas.length > 0 && filtradas.every((p) => selSet.has(p.id));
  const algumSelecionadoAtribuido = selecao.some((id) => atrib.has(id));
  const notasSelecionadas = useMemo(() => {
    const porId = new Map((dataset?.paradas ?? []).map((p) => [p.id, p]));
    return selecao.reduce((s, id) => s + (porId.get(id)?.notas.length ?? 0), 0);
  }, [selecao, dataset]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {recolher && (
        <div className="flex h-11 shrink-0 items-center justify-between border-b px-4">
          <h2 className="text-sm font-semibold">Notas</h2>
          <Button
            variant="ghost"
            size="icon"
            className="-mr-2 h-8 w-8"
            aria-label="Recolher notas"
            title="Recolher notas"
            onClick={recolher}
          >
            <PanelLeftClose className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 px-4 pt-3">
        <Contador rotulo="Notas" valor={contadores.total} />
        <Contador rotulo="Não atribuídas" valor={contadores.nao} destaque={contadores.nao > 0} />
        <Contador rotulo="Equipamentos" valor={dataset?.paradas.length ?? 0} />
      </div>
      <div className="mt-2 grid grid-cols-4 gap-1.5 px-4">
        {contadores.p.map((v, i) => (
          <div
            key={i}
            className="flex items-center justify-between rounded-md bg-muted px-1.5 py-1"
          >
            <PrioridadeBadge prioridade={i + 1} className={i === 3 ? "after:content-['+']" : ""} />
            <span className="tabular text-sm font-semibold">{v}</span>
          </div>
        ))}
      </div>

      <div className="space-y-2 border-b px-4 pb-3 pt-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={filtros.busca}
            onChange={(e) => setFiltros({ busca: e.target.value })}
            placeholder="Buscar equipamento, nota, endereço…"
            className="h-9 pl-8"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="multiple"
            size="sm"
            variant="outline"
            value={filtros.prioridades.map(String)}
            onValueChange={(v) => setFiltros({ prioridades: v.map(Number) })}
            aria-label="Filtrar por prioridade"
          >
            {[1, 2, 3, 4].map((p) => (
              <ToggleGroupItem
                key={p}
                value={String(p)}
                className="h-8 px-2 tabular text-xs"
                aria-label={`Prioridade ${p}`}
              >
                P{p}
                {p === 4 ? "+" : ""}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Select
            value={filtros.tipo ?? "__todos"}
            onValueChange={(v) => setFiltros({ tipo: v === "__todos" ? null : v })}
          >
            <SelectTrigger className="h-8 min-w-0 flex-1 text-xs" aria-label="Tipo de serviço">
              <SelectValue placeholder="Tipo de serviço" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__todos">Todos os tipos</SelectItem>
              {(dataset?.tiposServico ?? []).map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={filtros.status}
          onValueChange={(v) => v && setFiltros({ status: v as typeof filtros.status })}
          className="w-full"
          aria-label="Filtrar por situação"
        >
          <ToggleGroupItem
            value="todos"
            className="h-8 flex-1 whitespace-nowrap px-1 text-[11.5px]"
          >
            Todos
          </ToggleGroupItem>
          <ToggleGroupItem value="nao" className="h-8 flex-1 whitespace-nowrap px-1 text-[11.5px]">
            Não atribuídos
          </ToggleGroupItem>
          <ToggleGroupItem value="sim" className="h-8 flex-1 whitespace-nowrap px-1 text-[11.5px]">
            Atribuídos
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {recorte && (
        <div className="flex items-center justify-between gap-2 border-b bg-accent px-4 py-1.5 text-xs text-accent-foreground">
          <span>
            Mostrando só: <b>{recorte.rotulo}</b>
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setRecorte(null)}
          >
            <X className="h-3.5 w-3.5" /> Ver todas
          </Button>
        </div>
      )}

      <div className="flex items-center justify-between border-b px-4 py-2 text-xs text-muted-foreground">
        <label className="flex cursor-pointer items-center gap-2">
          <Checkbox
            checked={todosFiltradosSelecionados}
            onCheckedChange={(v) =>
              v
                ? definirSelecao([...selecao, ...filtradas.map((p) => p.id)])
                : definirSelecao(selecao.filter((id) => !filtradas.some((p) => p.id === id)))
            }
            aria-label="Selecionar todos os filtrados"
          />
          Selecionar {filtradas.length} filtrado(s)
        </label>
        <span className="tabular">
          {filtradas.length}/{dataset?.paradas.length ?? 0}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {filtradas.length === 0 && (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            Nenhum equipamento com esses filtros.
          </div>
        )}
        <ul>
          {filtradas.slice(0, LIMITE_LISTA).map((p) => {
            const a = atrib.get(p.id);
            const eq = a ? equipesPorId.get(a.equipeId) : undefined;
            const sel = selSet.has(p.id);
            return (
              <ItemNota key={p.id} parada={p} selecionada={sel} equipe={eq} ordem={a?.ordem} />
            );
          })}
        </ul>
        {filtradas.length > LIMITE_LISTA && (
          <div className="px-4 py-3 text-center text-xs text-muted-foreground">
            Mostrando {LIMITE_LISTA} de {filtradas.length}. Use os filtros para refinar.
          </div>
        )}
      </div>

      {selecao.length > 0 && (
        <div className="border-t bg-card px-4 py-3 shadow-float">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span>
              <b className="tabular">{selecao.length}</b> equipamento(s) ·{" "}
              <span className="tabular">{notasSelecionadas}</span> nota(s)
            </span>
            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={limparSelecao}>
              <X className="h-3.5 w-3.5" /> Limpar
            </Button>
          </div>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              onClick={() => setDestinarAberto(true)}
              disabled={!equipes.length}
            >
              <Send className="h-4 w-4" /> Destinar para equipe
            </Button>
            {algumSelecionadoAtribuido && (
              <Button
                variant="outline"
                onClick={() => removerAtribuicao(selecao)}
                title="Remover da equipe"
              >
                <Undo2 className="h-4 w-4" />
                <span className="sr-only">Remover da equipe</span>
              </Button>
            )}
          </div>
          {!equipes.length && (
            <p className="mt-2 text-xs text-muted-foreground">
              Cadastre uma equipe antes de destinar.
            </p>
          )}
        </div>
      )}
      <DestinarDialog aberto={destinarAberto} onOpenChange={setDestinarAberto} />
    </div>
  );
}

/** Nota da lista: clicar mostra no mapa; arrastar leva para uma equipe do cronograma. */
function ItemNota({
  parada: p,
  selecionada: sel,
  equipe: eq,
  ordem,
}: {
  parada: Parada;
  selecionada: boolean;
  equipe: Equipe | undefined;
  ordem: number | undefined;
}) {
  const alternarSelecao = useAppStore((s) => s.alternarSelecao);
  const focar = useAppStore((s) => s.focar);
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `nota:${p.id}`,
    data: { visita: p.id },
  });
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      className={cn(
        "group flex cursor-pointer select-none gap-2 border-b border-border/60 px-4 py-2.5 transition-colors hover:bg-muted/60",
        sel && "bg-accent hover:bg-accent",
        isDragging && "opacity-50",
      )}
      onClick={(e) => (e.ctrlKey || e.metaKey || e.shiftKey ? alternarSelecao(p.id) : focar(p.id))}
    >
      <GripVertical
        aria-hidden
        className="-ml-2 mt-0.5 hidden h-4 w-4 shrink-0 cursor-grab text-muted-foreground/60 group-hover:text-foreground md:block"
      />
      <Checkbox
        checked={sel}
        onCheckedChange={() => alternarSelecao(p.id)}
        onClick={(e) => e.stopPropagation()}
        className="mt-0.5"
        aria-label={`Selecionar ${p.id}`}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <PrioridadeBadge prioridade={p.prioridade} />
          <span className="tabular text-[13px] font-semibold">{p.id}</span>
          <span className="truncate text-xs text-muted-foreground">{p.descricao}</span>
        </div>
        <div className="mt-0.5 truncate text-xs text-muted-foreground">{p.endereco}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
          <span>
            <b className="tabular">{p.notas.length}</b> nota
            {p.notas.length > 1 ? "s" : ""}
          </span>
          <span className="tabular text-muted-foreground">{fmtDuracao(p.tempoMin)}</span>
          <span className="truncate text-muted-foreground">
            {[...new Set(p.notas.map((n) => n.tipoServico))].join(", ")}
          </span>
        </div>
        {eq && (
          <div className="mt-1.5">
            <EquipeChip nome={`${ordem}º · ${eq.nome}`} cor={corEquipe(eq.cor)} />
          </div>
        )}
      </div>
    </li>
  );
}

function Contador({
  rotulo,
  valor,
  destaque,
}: {
  rotulo: string;
  valor: number;
  destaque?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border bg-card px-3 py-2",
        destaque && "border-signal/60 bg-signal/10",
      )}
    >
      <div className="tabular text-xl font-semibold leading-none">{valor}</div>
      <div className="mt-1 text-[11px] text-muted-foreground">{rotulo}</div>
    </div>
  );
}
