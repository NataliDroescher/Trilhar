import { perfilPorId } from "@/lib/scheduling/perfis";
import { useMemo, useState } from "react";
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
import {
  ArrowRightLeft,
  ChevronDown,
  GripVertical,
  Lock,
  LockOpen,
  MapPinOff,
  Printer,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { corEquipe, fmtDataIso, fmtDuracao, fmtKm, minParaHoraSafe } from "@/lib/domain/format";
import type { Equipe, Parada } from "@/lib/domain/types";
import type { Trecho } from "@/lib/routing/metrics";
import { temViolacao } from "@/lib/routing/metrics";
import { useParadasPorId, useRoteiros, type RoteiroEquipe } from "@/hooks/useRoteiro";
import { provedorEfetivo, useAppStore } from "@/store/useAppStore";
import { useEquipesVisiveis } from "@/hooks/useEquipesVisiveis";
import { cn } from "@/lib/utils";
import { MetricasEquipe } from "./MetricasEquipe";
import { PrioridadeBadge } from "./PrioridadeBadge";
import { RiscoClima } from "./RiscoClima";
import { AvisosDia } from "./AvisosDia";
import { BannerPrevia } from "./AcoesRegiao";

/** `grade`: ocupa o centro da tela, com os cartões das equipes em colunas. */
export function PainelRoteiros({ grade }: { grade?: boolean }) {
  const roteiros = useRoteiros();
  const limparRotas = useAppStore((s) => s.limparRotas);
  const criterioAtivo = useAppStore((s) => s.criterioAtivo);
  const opcaoAlternativa = useAppStore((s) => s.opcaoAlternativa);
  const alternarComparacao = useAppStore((s) => s.alternarComparacao);
  const matrizViagem = useAppStore((s) => s.matrizViagem);
  const provedor = useAppStore(provedorEfetivo);
  const filtro = useEquipesVisiveis();
  // Menu Equipes: só as equipes escolhidas, sem a lista de não atendidas.
  const visiveis = roteiros.filter((r) =>
    filtro ? filtro.has(r.equipe.id) : r.paradas.length || r.equipe.ativa,
  );
  const totais = useMemo(
    () =>
      visiveis.reduce(
        (t, r) => ({
          s: t.s + r.metricas.servicos,
          km: t.km + r.metricas.kmTotal,
          p: t.p + r.paradas.length,
          servico: t.servico + r.metricas.servicoMin,
          cena: t.cena + r.metricas.preparoMin,
          trajeto: t.trajeto + r.metricas.deslocamentoMin,
          total: t.total + r.metricas.tempoTotalMin,
        }),
        { s: 0, km: 0, p: 0, servico: 0, cena: 0, trajeto: 0, total: 0 },
      ),
    [visiveis],
  );

  if (!visiveis.length)
    return (
      <div className="px-6 py-12 text-center text-sm text-muted-foreground">
        Nenhuma equipe ativa. Cadastre equipes em <b>Equipes</b> ou use{" "}
        <b>Roteirizar automaticamente</b>.
      </div>
    );

  return (
    <div className="h-full overflow-y-auto">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3 text-xs">
        <div className="text-muted-foreground">
          {criterioAtivo && (
            <span className="mb-1 inline-block rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">
              {perfilPorId(criterioAtivo).nome}
            </span>
          )}
          <br />
          <b className="tabular text-foreground">{totais.p}</b> paradas ·{" "}
          <b className="tabular text-foreground">{totais.s}</b> serviços ·{" "}
          <b className="tabular text-foreground">{fmtKm(totais.km)}</b>
          <br />
          Serviço <b className="tabular text-foreground">{fmtDuracao(totais.servico)}</b>
          {totais.cena > 0 && (
            <>
              {" "}
              · montar cena <b className="tabular text-foreground">{fmtDuracao(totais.cena)}</b>
            </>
          )}{" "}
          · trajeto <b className="tabular text-foreground">{fmtDuracao(totais.trajeto)}</b>
          <br />
          Total <b className="tabular text-foreground">{fmtDuracao(totais.total)}</b>
          <FonteDistancias
            provedor={provedor}
            carregada={matrizViagem?.provedor ?? null}
            aviso={matrizViagem?.aviso}
          />
        </div>
        <div className="flex items-center gap-1">
          {opcaoAlternativa && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={alternarComparacao}
            >
              Alternar opção
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 text-xs">
                <Trash2 className="h-3.5 w-3.5" /> Limpar
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => limparRotas(true)}>
                Limpar só não travadas
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={() => limparRotas(false)}>
                Limpar todas as atribuições
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <BannerPrevia compacto />
      <RiscoClima />
      <AvisosDia />
      <div
        className={
          grade
            ? "grid items-start gap-3 p-3 [grid-template-columns:repeat(auto-fill,minmax(340px,1fr))]"
            : "space-y-3 p-3"
        }
      >
        {visiveis.map((r) => (
          <CartaoEquipe key={r.equipe.id} roteiro={r} />
        ))}
        {!filtro && <NaoAtendidas />}
      </div>
    </div>
  );
}

/** Notas que ficaram de fora, com o motivo de cada uma. */
export function NaoAtendidas() {
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const remarcacoes = useAppStore((s) => s.remarcacoesClima);
  const definirSelecao = useAppStore((s) => s.definirSelecao);
  const setAba = useAppStore((s) => s.setAbaLateral);
  const setPainel = useAppStore((s) => s.setPainel);
  const setListaEsquerda = useAppStore((s) => s.setListaEsquerda);
  const porId = useParadasPorId();
  if (!naoAtendidas.length) return null;
  return (
    <div className="rounded-lg border border-destructive/40 bg-card shadow-panel">
      <div className="flex items-center justify-between border-b px-3 py-2.5">
        <div className="flex items-center gap-2 font-display text-sm font-semibold">
          <MapPinOff className="h-4 w-4 text-destructive" /> Não atendidas
          <span className="tabular rounded bg-destructive/10 px-1.5 text-xs text-destructive">
            {naoAtendidas.length}
          </span>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          onClick={() => {
            definirSelecao(naoAtendidas.map((n) => n.idEquipamento));
            setAba("notas");
            setListaEsquerda("notas");
            setPainel("notas", true);
          }}
        >
          Selecionar todas
        </Button>
      </div>
      <ul className="max-h-72 overflow-y-auto">
        {naoAtendidas.map((n) => {
          const p = porId.get(n.idEquipamento);
          return (
            <li
              key={n.idEquipamento}
              title={n.detalhes?.join("\n")}
              className="flex items-center gap-2 border-b border-border/60 px-3 py-2 text-xs last:border-0"
            >
              {p && <PrioridadeBadge prioridade={p.prioridade} />}
              <span className="tabular font-semibold">{n.idEquipamento}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{p?.endereco}</span>
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10.5px] font-medium">
                {n.motivo}
              </span>
              {n.remarcarPara && (
                <span
                  className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10.5px] font-medium text-primary"
                  title="Dia em que a nota entrou na programação de vários dias"
                >
                  → {fmtDataIso(n.remarcarPara).slice(0, 5)}
                </span>
              )}
              {!n.remarcarPara &&
                n.motivo === "Restrição climática" &&
                n.idEquipamento in remarcacoes && (
                  <span
                    className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10.5px] font-medium text-primary"
                    title="Próximo dia bom pela previsão; entra na programação desse dia pela prioridade"
                  >
                    {remarcacoes[n.idEquipamento]
                      ? `→ ${fmtDataIso(remarcacoes[n.idEquipamento]!).slice(0, 5)}`
                      : "sem dia bom em 7 dias"}
                  </span>
                )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function CartaoEquipe({ roteiro }: { roteiro: RoteiroEquipe }) {
  const { equipe, paradas, metricas } = roteiro;
  const [aberto, setAberto] = useState(true);
  const travadas = useAppStore((s) => s.travadas);
  const otimizarEquipe = useAppStore((s) => s.otimizarEquipe);
  const travarEquipe = useAppStore((s) => s.travarEquipe);
  const setImpressao = useAppStore((s) => s.setImpressao);
  const todasTravadas = paradas.length > 0 && paradas.every((p) => travadas[p.id]);
  const violou = temViolacao(metricas);

  const imprimir = () => {
    setImpressao(equipe.id);
    setTimeout(() => {
      window.print();
      setImpressao(null);
    }, 80);
  };

  return (
    <Collapsible open={aberto} onOpenChange={setAberto}>
      <div
        className={cn(
          "overflow-hidden rounded-lg border bg-card shadow-panel",
          violou && "border-destructive/50",
        )}
      >
        <div
          className="flex items-center gap-2 px-3 py-2.5"
          style={{ boxShadow: `inset 4px 0 0 ${corEquipe(equipe.cor)}` }}
        >
          <CollapsibleTrigger asChild>
            <button className="flex min-w-0 flex-1 items-center gap-2 text-left">
              <ChevronDown
                className={cn(
                  "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                  !aberto && "-rotate-90",
                )}
              />
              <span className="line-clamp-2 font-display text-sm font-semibold">{equipe.nome}</span>
              <span className="tabular shrink-0 text-xs text-muted-foreground">
                {paradas.length} paradas
              </span>
            </button>
          </CollapsibleTrigger>
          <div className="flex shrink-0 items-center">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              title="Reotimizar ordem"
              aria-label="Reotimizar ordem"
              onClick={() => otimizarEquipe(equipe.id)}
              disabled={paradas.length < 2}
            >
              <Sparkles className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              title={todasTravadas ? "Destravar todas" : "Travar todas"}
              aria-label={todasTravadas ? "Destravar todas" : "Travar todas"}
              onClick={() => travarEquipe(equipe.id, !todasTravadas)}
              disabled={!paradas.length}
            >
              {todasTravadas ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <LockOpen className="h-3.5 w-3.5" />
              )}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              title="Imprimir / PDF"
              aria-label="Imprimir roteiro"
              onClick={imprimir}
              disabled={!paradas.length}
            >
              <Printer className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
        <div className="px-3 pb-3">
          <MetricasEquipe equipe={equipe} m={metricas} compacto />
          <div className="mt-1.5 text-[11px] text-muted-foreground">
            Saída <span className="tabular">{minParaHoraSafe(metricas.inicioMin)}</span> · término
            previsto{" "}
            <span
              className={cn(
                "tabular",
                metricas.violacoes.jornada && "font-semibold text-destructive",
              )}
            >
              {minParaHoraSafe(metricas.fimMin)}
            </span>
            {(metricas.horaExtraMin ?? 0) > 0.5 && (
              <>
                {" "}
                · hora extra{" "}
                <span className="tabular">{fmtDuracao(metricas.horaExtraMin ?? 0)}</span>
              </>
            )}
          </div>
          {!!metricas.alertas?.length && (
            <ul className="mt-1.5 space-y-0.5 rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1 text-[11px] text-destructive">
              {metricas.alertas.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          )}
        </div>
        <CollapsibleContent>
          {paradas.length === 0 ? (
            <div className="border-t px-3 py-4 text-center text-xs text-muted-foreground">
              Sem paradas atribuídas.
            </div>
          ) : (
            <ListaParadas roteiro={roteiro} />
          )}
          {metricas.retornoKm > 0 && (
            <div className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">
              Retorno à base: <span className="tabular">{fmtKm(metricas.retornoKm)}</span>
            </div>
          )}
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

/** Paradas da equipe na ordem da rota: arrastar muda a ordem; cada linha trava, move ou remove. */
export function ListaParadas({ roteiro }: { roteiro: RoteiroEquipe }) {
  const { equipe, paradas, metricas } = roteiro;
  const travadas = useAppStore((s) => s.travadas);
  const reordenar = useAppStore((s) => s.reordenar);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = paradas.map((p) => p.id);
    reordenar(
      equipe.id,
      arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))),
    );
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={paradas.map((p) => p.id)} strategy={verticalListSortingStrategy}>
        <ol className="border-t">
          {paradas.map((p, i) => (
            <LinhaParada
              key={p.id}
              parada={p}
              ordem={i + 1}
              trecho={metricas.trechos[i]}
              equipe={equipe}
              travada={!!travadas[p.id]}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function LinhaParada({
  parada,
  ordem,
  trecho,
  equipe,
  travada,
}: {
  parada: Parada;
  ordem: number;
  trecho: Trecho | undefined;
  equipe: Equipe;
  travada: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: parada.id,
  });
  const equipes = useAppStore((s) => s.equipes);
  const alternarTrava = useAppStore((s) => s.alternarTrava);
  const removerAtribuicao = useAppStore((s) => s.removerAtribuicao);
  const atribuir = useAppStore((s) => s.atribuir);
  const focar = useAppStore((s) => s.focar);
  const remover = () => {
    removerAtribuicao([parada.id]);
    toast.success(`${parada.id} saiu de ${equipe.nome}`, {
      description: "Voltou para as notas não atribuídas.",
      action: { label: "Desfazer", onClick: () => useAppStore.getState().desfazer() },
    });
  };
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex gap-2 border-b border-border/60 bg-card px-2 py-2 last:border-0",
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
      <span
        className="tabular mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10.5px] font-bold text-primary-foreground"
        style={{ background: corEquipe(equipe.cor) }}
      >
        {ordem}
      </span>
      <div className="min-w-0 flex-1 cursor-pointer" onClick={() => focar(parada.id)}>
        <div className="flex items-center gap-1.5">
          <span className="tabular text-[12.5px] font-semibold">{parada.id}</span>
          <PrioridadeBadge prioridade={parada.prioridade} />
          {trecho && (
            <span className="tabular ml-auto text-[11px] text-muted-foreground">
              {minParaHoraSafe(trecho.chegadaMin)}
              {trecho.inicioServicoMin !== undefined &&
                ` · início ${minParaHoraSafe(trecho.inicioServicoMin)}`}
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
          <div
            className="tabular mt-0.5 text-[10.5px] text-muted-foreground"
            title={trecho.ajustes?.join(" · ")}
          >
            trecho {fmtKm(trecho.distanciaKm)} · {fmtDuracao(trecho.deslocamentoMin)} de
            deslocamento
            {!!trecho.ajustes?.length && (
              <span className="text-warning"> · {trecho.ajustes.length} ajuste(s)</span>
            )}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-center gap-0.5">
        <Button
          size="icon"
          variant="ghost"
          className={cn("h-6 w-6", travada && "text-primary")}
          title={travada ? "Destravar" : "Travar nesta equipe"}
          aria-label={travada ? "Destravar" : "Travar"}
          onClick={() => alternarTrava(parada.id)}
        >
          {travada ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6"
              title="Trocar de equipe"
              aria-label="Trocar de equipe"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Mover para</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {equipes
              .filter((e) => e.id !== equipe.id)
              .map((e) => (
                <DropdownMenuItem key={e.id} onClick={() => atribuir([parada.id], e.id)}>
                  <span
                    className="h-2.5 w-2.5 rounded-[2px]"
                    style={{ background: corEquipe(e.cor) }}
                  />
                  {e.nome}
                </DropdownMenuItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="icon"
          variant="ghost"
          className="h-6 w-6"
          title="Remover da equipe"
          aria-label="Remover da equipe"
          onClick={remover}
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </li>
  );
}

/** Mostra de onde vêm as distâncias e tempos exibidos (ruas reais ou estimativa em linha reta). */
function FonteDistancias({
  provedor,
  carregada,
  aviso,
}: {
  provedor: string;
  carregada: string | null;
  aviso?: string | undefined;
}) {
  const nomes: Record<string, string> = {
    ors: "OpenRouteService",
    osrm: "OSRM",
    linha_reta: "linha reta",
  };
  const reais = provedor !== "linha_reta" && carregada === provedor && !aviso;
  const texto =
    provedor === "linha_reta"
      ? "Distâncias: estimativa em linha reta × fator"
      : carregada !== provedor
        ? `Distâncias: carregando ${nomes[provedor] ?? provedor}…`
        : aviso
          ? `Distâncias: ${nomes[provedor] ?? provedor} parcial (parte em linha reta)`
          : `Distâncias: ${nomes[provedor] ?? provedor} · ruas reais`;
  return (
    <span
      title={aviso}
      className={cn(
        "mt-1 block w-fit rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
        reais
          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
          : "bg-warning/15 text-warning",
      )}
    >
      {texto}
    </span>
  );
}
