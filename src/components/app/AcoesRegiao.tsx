import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, Eye, GripVertical, ListPlus, Loader2, Route, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useContextoMotor, useParadasPorId } from "@/hooks/useRoteiro";
import { useRoteirizarRegiao } from "@/hooks/useRoteirizarRegiao";
import { corEquipe, fmtDuracao, fmtKm, minParaHoraSafe } from "@/lib/domain/format";
import type { Equipe, NaoAtendida, Parada } from "@/lib/domain/types";
import type { Trecho } from "@/lib/routing/metrics";
import type { Contexto } from "@/lib/scheduling/contexto";
import { metricasDaRota } from "@/lib/scheduling/metricas";
import {
  aplicarEdicaoRegiao,
  edicaoInicial,
  equipesDisponiveis,
  type EdicaoRegiao,
  type PropostaRegiao,
} from "@/lib/scheduling/roteirizarRegiao";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";
import { MetricasEquipe } from "./MetricasEquipe";
import { PrioridadeBadge } from "./PrioridadeBadge";

/**
 * Barra que aparece no mapa quando há equipamentos selecionados (região marcada com retângulo,
 * polígono ou Ctrl+clique): um clique roteiriza a seleção e abre a prévia.
 */
export function BarraSelecao() {
  const selecao = useAppStore((s) => s.selecao);
  const proposta = useAppStore((s) => s.propostaRegiao);
  const limpar = useAppStore((s) => s.limparSelecao);
  const equipes = useAppStore((s) => s.equipes);
  const { roteirizar, rodando } = useRoteirizarRegiao();
  // Quantas equipes atendem a região (0 = todas as disponíveis).
  const [numEquipes, setNumEquipes] = useState(0);
  const disponiveis = equipesDisponiveis(equipes).length;
  if (!selecao.length || proposta) return null;
  return (
    <div className="mapa-controle-escuro absolute bottom-3 left-1/2 z-[520] flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs shadow-float">
      <span className="font-semibold">{selecao.length} equipamento(s) selecionado(s)</span>
      <select
        className="h-8 rounded-md border bg-background px-2 text-[12px]"
        value={numEquipes > disponiveis ? 0 : numEquipes}
        onChange={(e) => setNumEquipes(Number(e.target.value))}
        aria-label="Quantas equipes atendem a região"
        title="Quantas equipes atendem a região selecionada: ficam as que mais alcançam as notas marcadas"
      >
        <option value={0}>Todas as equipes ({disponiveis})</option>
        {Array.from({ length: Math.max(0, disponiveis - 1) }, (_, i) => i + 1).map((k) => (
          <option key={k} value={k}>
            {k} equipe{k > 1 ? "s" : ""}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        onClick={() => void roteirizar(numEquipes || undefined)}
        disabled={rodando}
        title="Divide a seleção em regiões, uma por equipe (rotas sem cruzar), P1 primeiro, sem passar da jornada, e mostra a prévia"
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

/**
 * Aviso da prévia do roteiro (mapa e painel): o resultado já aparece, mas só vale ao confirmar.
 * Descartar volta exatamente ao roteiro anterior.
 */
export function BannerPrevia({ compacto }: { compacto?: boolean }) {
  const previa = useAppStore((s) => s.previa);
  const rotas = useAppStore((s) => s.rotas);
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const confirmar = useAppStore((s) => s.confirmarPrevia);
  const descartar = useAppStore((s) => s.descartarPrevia);
  if (!previa) return null;
  const sugestao = previa.origem === "automatica";
  const paradas = Object.values(rotas).flat().length;
  const antes = Object.values(previa.antes.rotas).flat().length;
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center gap-2 text-xs",
        compacto
          ? "border-b bg-warning/15 px-4 py-2"
          : "mapa-controle-escuro absolute left-1/2 top-3 z-[520] w-max max-w-[calc(100%-7rem)] -translate-x-1/2 rounded-xl border border-warning px-3 py-2 shadow-float",
      )}
    >
      <span>
        <b>{sugestao ? "Sugestão do otimizador" : "Prévia do roteiro"}</b> · {paradas} parada(s)
        {paradas !== antes ? ` (${paradas - antes >= 0 ? "+" : ""}${paradas - antes})` : ""} ·{" "}
        {naoAtendidas.length} sem atribuição
        {!sugestao && " · ainda não confirmado"}
      </span>
      {/* A sugestão do otimizador se aprova no botão do cabeçalho, com o resumo do dia. */}
      {!sugestao && (
        <Button
          size="sm"
          onClick={() => {
            confirmar();
            toast.success("Roteiro confirmado");
          }}
        >
          <Check className="h-4 w-4" /> Confirmar
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={descartar}>
        <Undo2 className="h-4 w-4" /> Descartar
      </Button>
    </div>
  );
}

/**
 * Prévia da roteirização da seleção, antes de mexer no roteiro: o planejador marca quais
 * notas entram, muda a ordem arrastando, manda para uma equipe o que não coube e só então
 * inclui no roteiro. Cancelar não altera nada.
 */
export function PreviaRegiaoDialog() {
  const proposta = useAppStore((s) => s.propostaRegiao);
  const fechar = useAppStore((s) => s.setPropostaRegiao);
  return (
    <Dialog open={!!proposta} onOpenChange={(v) => !v && fechar(null)}>
      {proposta && <ConteudoPrevia proposta={proposta} />}
    </Dialog>
  );
}

function ConteudoPrevia({ proposta }: { proposta: PropostaRegiao }) {
  const equipes = useAppStore((s) => s.equipes);
  const rotasAtuais = useAppStore((s) => s.rotas);
  const fechar = useAppStore((s) => s.setPropostaRegiao);
  const incluirRegiao = useAppStore((s) => s.incluirRegiao);
  const porId = useParadasPorId();
  const ctx = useContextoMotor();
  const [ed, setEd] = useState<EdicaoRegiao>(() => edicaoInicial(proposta));

  const novas = useMemo(() => new Set(proposta.novas), [proposta]);
  const motivos = useMemo(
    () => new Map(proposta.naoAtendidas.map((n) => [n.idEquipamento, n])),
    [proposta],
  );
  const ativas = equipes.filter((e) => e.ativa).length ? equipes.filter((e) => e.ativa) : equipes;
  const naPrevia = new Set(Object.values(ed.ordem).flat());
  const semEquipe = proposta.naoAtendidas.filter((n) => !naPrevia.has(n.idEquipamento));
  const resultado = aplicarEdicaoRegiao(proposta, ed);
  const notasIncluidas = resultado.incluidas.reduce(
    (n, id) => n + (porId.get(id)?.notas.length ?? 0),
    0,
  );

  const alternar = (eq: string, id: string) =>
    setEd((e) => {
      const incluidas = new Set(e.incluidas);
      if (incluidas.has(id)) {
        incluidas.delete(id);
        // Nota que não tinha cabido: desmarcar devolve para a lista "sem equipe".
        if (motivos.has(id))
          return {
            incluidas,
            ordem: { ...e.ordem, [eq]: e.ordem[eq]!.filter((x) => x !== id) },
          };
      } else incluidas.add(id);
      return { ...e, incluidas };
    });
  const reordenar = (eq: string, ids: string[]) =>
    setEd((e) => ({ ...e, ordem: { ...e.ordem, [eq]: ids } }));
  const enviar = (id: string, eq: string) =>
    setEd((e) => ({
      ordem: { ...e.ordem, [eq]: [...(e.ordem[eq] ?? rotasAtuais[eq] ?? []), id] },
      incluidas: new Set([...e.incluidas, id]),
    }));

  const incluir = () => {
    incluirRegiao(resultado.rotas, resultado.naoAtendidas, proposta.novas);
    toast.info(
      `Prévia no mapa: ${resultado.incluidas.length} equipamento(s) · ${notasIncluidas} nota(s)`,
      {
        description: [
          proposta.novas.length > resultado.incluidas.length
            ? `${proposta.novas.length - resultado.incluidas.length} ficaram fora e continuam pendentes.`
            : "",
          "Confira e clique em Confirmar (ou Descartar).",
        ]
          .filter(Boolean)
          .join(" "),
      },
    );
  };

  const cartoes = Object.entries(ed.ordem)
    .map(([eqId, ids]) => ({ equipe: equipes.find((e) => e.id === eqId), ids }))
    .filter((c): c is { equipe: Equipe; ids: string[] } => !!c.equipe);

  return (
    <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ListPlus className="h-5 w-5 text-primary" /> Prévia da roteirização
        </DialogTitle>
        <DialogDescription>
          {proposta.novas.length} equipamento(s) da seleção distribuídos pelas equipes mais
          próximas, P1 primeiro. Marque o que entra, arraste para mudar a ordem e clique em{" "}
          <b>Ver prévia no mapa</b>. O roteiro só muda quando você confirmar.
          {proposta.jaRoteirizadas.length > 0 &&
            ` ${proposta.jaRoteirizadas.length} já estavam no roteiro e foram mantidos.`}
        </DialogDescription>
      </DialogHeader>

      <div className="-mx-6 min-h-0 flex-1 space-y-3 overflow-y-auto px-6">
        {cartoes.map(({ equipe, ids }) => (
          <CartaoPrevia
            key={equipe.id}
            equipe={equipe}
            ids={ids}
            novas={novas}
            incluidas={ed.incluidas}
            motivos={motivos}
            porId={porId}
            ctx={ctx}
            alternar={(id) => alternar(equipe.id, id)}
            reordenar={(novaOrdem) => reordenar(equipe.id, novaOrdem)}
          />
        ))}

        {semEquipe.length > 0 && (
          <section className="rounded-lg border border-dashed p-3">
            <h3 className="text-sm font-semibold">Sem equipe ({semEquipe.length})</h3>
            <p className="mb-2 text-[11.5px] text-muted-foreground">
              Não couberam sem violar uma restrição. Se precisar, inclua mesmo assim numa equipe:
              entra no fim da rota e você ajusta a ordem.
            </p>
            <ul className="divide-y">
              {semEquipe.map((n) => (
                <LinhaSemEquipe
                  key={n.idEquipamento}
                  n={n}
                  parada={porId.get(n.idEquipamento)}
                  equipes={ativas}
                  enviar={(eq) => enviar(n.idEquipamento, eq)}
                />
              ))}
            </ul>
          </section>
        )}
      </div>

      <DialogFooter className="gap-2 sm:justify-between">
        <span className="self-center text-xs text-muted-foreground">
          {resultado.incluidas.length} de {proposta.novas.length} equipamento(s) · {notasIncluidas}{" "}
          nota(s) a incluir
        </span>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => fechar(null)}>
            Cancelar
          </Button>
          <Button onClick={incluir} disabled={!resultado.incluidas.length}>
            <Eye className="h-4 w-4" /> Ver prévia no mapa
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  );
}

function CartaoPrevia({
  equipe,
  ids,
  novas,
  incluidas,
  motivos,
  porId,
  ctx,
  alternar,
  reordenar,
}: {
  equipe: Equipe;
  ids: string[];
  novas: ReadonlySet<string>;
  incluidas: ReadonlySet<string>;
  motivos: ReadonlyMap<string, NaoAtendida>;
  porId: ReadonlyMap<string, Parada>;
  ctx: Contexto;
  alternar: (id: string) => void;
  reordenar: (ids: string[]) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const entra = (id: string) => !novas.has(id) || incluidas.has(id);
  // Métricas e horários da rota como ficaria: só o que está marcado, na ordem da tela.
  const { m, trechos, posicao } = useMemo(() => {
    const rota = ids
      .filter(entra)
      .map((id) => porId.get(id))
      .filter((p): p is Parada => !!p);
    const m = metricasDaRota(equipe, rota, ctx);
    return {
      m,
      trechos: new Map(m.trechos.map((t) => [t.idEquipamento, t])),
      posicao: new Map(rota.map((p, i) => [p.id, i + 1])),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipe, ids, incluidas, porId, ctx]);
  const qtdNovas = ids.filter((id) => novas.has(id) && incluidas.has(id)).length;

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    reordenar(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };

  return (
    <section className="rounded-lg border">
      <header
        className="space-y-2 border-b px-3 py-2"
        style={{ borderLeft: `4px solid ${corEquipe(equipe.cor)}` }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{equipe.nome}</span>
          <span className="text-xs text-muted-foreground">
            +{qtdNovas} nova(s) · término previsto{" "}
            <b className="tabular text-foreground">{minParaHoraSafe(m.fimMin)}</b>
          </span>
        </div>
        <MetricasEquipe equipe={equipe} m={m} compacto />
      </header>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol>
            {ids.map((id) => {
              const p = porId.get(id);
              return p ? (
                <LinhaPrevia
                  key={id}
                  parada={p}
                  equipe={equipe}
                  nova={novas.has(id)}
                  marcada={entra(id)}
                  ordem={posicao.get(id)}
                  trecho={trechos.get(id)}
                  motivo={motivos.get(id)?.motivo}
                  alternar={() => alternar(id)}
                />
              ) : null;
            })}
          </ol>
        </SortableContext>
      </DndContext>
    </section>
  );
}

function LinhaPrevia({
  parada,
  equipe,
  nova,
  marcada,
  ordem,
  trecho,
  motivo,
  alternar,
}: {
  parada: Parada;
  equipe: Equipe;
  nova: boolean;
  marcada: boolean;
  ordem: number | undefined;
  trecho: Trecho | undefined;
  motivo: string | undefined;
  alternar: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: parada.id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex gap-2 border-b border-border/60 bg-card px-2 py-2 last:border-0",
        nova && marcada && "bg-primary/5",
        !marcada && "opacity-55",
        isDragging && "relative z-10 shadow-float",
      )}
    >
      <button
        className="mt-0.5 cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
        aria-label="Arrastar para reordenar"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      {nova ? (
        <Checkbox
          className="mt-0.5"
          checked={marcada}
          onCheckedChange={alternar}
          aria-label={marcada ? `Não incluir ${parada.id}` : `Incluir ${parada.id}`}
        />
      ) : (
        <span className="w-4" aria-hidden />
      )}
      <span
        className="tabular mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10.5px] font-bold text-primary-foreground"
        style={{ background: marcada ? corEquipe(equipe.cor) : "var(--muted-foreground)" }}
      >
        {ordem ?? "–"}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="tabular text-[12.5px] font-semibold">{parada.id}</span>
          <PrioridadeBadge prioridade={parada.prioridade} />
          {nova ? (
            <span className="rounded bg-primary/15 px-1.5 text-[10.5px] font-semibold text-primary">
              nova
            </span>
          ) : (
            <span className="rounded bg-muted px-1.5 text-[10.5px] text-muted-foreground">
              já no roteiro
            </span>
          )}
          {motivo && (
            <span className="rounded bg-warning/20 px-1.5 text-[10.5px]">não cabia: {motivo}</span>
          )}
          {trecho && (
            <span className="tabular ml-auto text-[11px] text-muted-foreground">
              {minParaHoraSafe(trecho.chegadaMin)}–{minParaHoraSafe(trecho.saidaMin)}
            </span>
          )}
        </div>
        <div className="truncate text-[11.5px] text-muted-foreground">{parada.endereco}</div>
        <div className="mt-0.5 space-y-0.5">
          {parada.notas.map((n) => (
            <div key={n.id} className="flex gap-1.5 text-[11px]">
              <span className="tabular text-muted-foreground">{n.id}</span>
              <span className="truncate">{n.tipoServico}</span>
              <span className="tabular ml-auto shrink-0 text-muted-foreground">
                P{n.prioridade} · {fmtDuracao(n.tempoMin)}
              </span>
            </div>
          ))}
        </div>
        {trecho && (
          <div className="tabular mt-0.5 text-[10.5px] text-muted-foreground">
            trecho {fmtKm(trecho.distanciaKm)} · {fmtDuracao(trecho.deslocamentoMin)} de
            deslocamento
          </div>
        )}
      </div>
    </li>
  );
}

function LinhaSemEquipe({
  n,
  parada,
  equipes,
  enviar,
}: {
  n: NaoAtendida;
  parada: Parada | undefined;
  equipes: Equipe[];
  enviar: (equipeId: string) => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-2 py-2 text-[12px]">
      <span className="tabular font-semibold">{n.idEquipamento}</span>
      {parada && <PrioridadeBadge prioridade={parada.prioridade} />}
      {parada && (
        <span className="text-muted-foreground">
          {parada.notas.length} nota(s) · {fmtDuracao(parada.tempoMin)}
        </span>
      )}
      <span className="rounded bg-warning/20 px-1.5 text-[10.5px]" title={n.detalhes?.join("\n")}>
        {n.motivo}
      </span>
      <select
        className="ml-auto h-7 rounded-md border bg-background px-2 text-[12px]"
        value=""
        onChange={(e) => e.target.value && enviar(e.target.value)}
        aria-label={`Incluir ${n.idEquipamento} em uma equipe`}
      >
        <option value="">Incluir em…</option>
        {equipes.map((e) => (
          <option key={e.id} value={e.id}>
            {e.nome}
          </option>
        ))}
      </select>
    </li>
  );
}
