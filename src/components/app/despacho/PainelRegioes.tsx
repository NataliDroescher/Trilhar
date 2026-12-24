import { useMemo, useState } from "react";
import { ChevronRight, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConflitos } from "@/hooks/useDespacho";
import { useEquipesVisiveis } from "@/hooks/useEquipesVisiveis";
import { useRoteiros } from "@/hooks/useRoteiro";
import { agruparPorRegiao, type EquipeNaArvore, type Grupo } from "@/lib/despacho/regioes";
import { corEquipe } from "@/lib/domain/format";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";
import { ListaParadas } from "../PainelRoteiros";

const comNotas = (equipes: EquipeNaArvore[]) =>
  equipes.filter((e) => e.notas > 0).map((e) => e.equipe.id);

/**
 * Equipes do roteiro por região → divisão. Clicar mostra só aquelas equipes no mapa, no
 * cronograma e na Grade (o mesmo filtro do menu Equipes). A seta da equipe abre as notas dela,
 * para mudar a ordem, trocar de equipe ou remover do roteiro.
 */
export function PainelRegioes() {
  const roteiros = useRoteiros();
  const conflitos = useConflitos();
  const visiveis = useEquipesVisiveis();
  const setEscolhidas = useAppStore((s) => s.setEquipesVisiveis);
  const setDetalhe = useAppStore((s) => s.setDetalhe);
  // Regiões começam abertas; divisões e equipes, fechadas. Guarda só o que o planejador mudou.
  const [mudou, setMudou] = useState<Record<string, boolean>>({});

  const equipeAberta = (id: string) => mudou[`equipe:${id}`] ?? false;
  const porEquipe = useMemo(() => new Map(roteiros.map((r) => [r.equipe.id, r])), [roteiros]);

  const regioes = useMemo(
    () =>
      agruparPorRegiao(
        roteiros
          .filter((r) => r.paradas.length || r.equipe.ativa)
          .map((r) => ({
            equipe: r.equipe,
            notas: r.metricas.servicos,
            conflito: conflitos.has(r.equipe.id),
          })),
      ),
    [roteiros, conflitos],
  );

  if (!roteiros.some((r) => r.paradas.length))
    return (
      <p className="px-6 py-12 text-center text-sm text-muted-foreground">
        As regiões aparecem aqui depois de gerar o roteiro. Clique em <b>Roteirizar</b>.
      </p>
    );

  const escolhido = (ids: string[]) =>
    !!visiveis && ids.length === visiveis.size && ids.every((id) => visiveis.has(id));
  /** Mostra só estas equipes; clicar de novo volta a mostrar todas. */
  const alternar = (ids: string[]) => setEscolhidas(escolhido(ids) ? [] : ids);

  const linhaGrupo = (g: Grupo, aberto: boolean, nivel: "regiao" | "divisao") => {
    const ids = comNotas(g.equipes);
    const abrir = (v: boolean) => setMudou((m) => ({ ...m, [g.chave]: v }));
    return (
      <div
        className={cn(
          "flex items-center gap-1 pr-3",
          nivel === "regiao" ? "bg-muted/60 pl-1.5" : "pl-5",
          escolhido(ids) && "bg-accent text-accent-foreground",
        )}
      >
        <button
          className="grid h-8 w-7 shrink-0 place-items-center rounded hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => abrir(!aberto)}
          aria-expanded={aberto}
          aria-label={`${aberto ? "Fechar" : "Abrir"} ${g.nome}`}
        >
          <ChevronRight className={cn("h-4 w-4 transition-transform", aberto && "rotate-90")} />
        </button>
        <button
          className="flex min-w-0 flex-1 items-center gap-2 rounded py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          disabled={!ids.length}
          aria-pressed={escolhido(ids)}
          title={ids.length ? `Mostrar só ${g.nome}` : "Nenhuma equipe com notas"}
          onClick={() => {
            abrir(true);
            alternar(ids);
          }}
        >
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "block truncate",
                nivel === "regiao" ? "text-sm font-bold" : "text-[13px] font-semibold",
              )}
            >
              {g.nome}
            </span>
            <span className="tabular block text-[11px] text-muted-foreground">
              {g.equipes.length} equipe{g.equipes.length === 1 ? "" : "s"} · {g.notas} nota
              {g.notas === 1 ? "" : "s"}
            </span>
          </span>
          {g.conflitos > 0 && (
            <span
              className="tabular flex shrink-0 items-center gap-0.5 text-xs font-semibold text-destructive"
              title={`${g.conflitos} equipe(s) com conflito`}
            >
              <TriangleAlert className="h-3.5 w-3.5" /> {g.conflitos}
            </span>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-b px-4 py-1.5 text-xs text-muted-foreground">
        {visiveis ? (
          <>
            <span>
              Mostrando <b className="tabular text-foreground">{visiveis.size}</b> equipe(s)
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setEscolhidas([])}
            >
              <X className="h-3.5 w-3.5" /> Ver todas
            </Button>
          </>
        ) : (
          "Clique em uma região, divisão ou equipe para ver só ela."
        )}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {regioes.map((r) => {
          const abertaR = mudou[r.chave] ?? true;
          return (
            <li key={r.chave} className="border-b">
              {linhaGrupo(r, abertaR, "regiao")}
              {abertaR && (
                <ul>
                  {r.divisoes.map((d) => {
                    const abertaD = mudou[d.chave] ?? false;
                    return (
                      <li key={d.chave} className="border-t border-border/60">
                        {linhaGrupo(d, abertaD, "divisao")}
                        {abertaD && (
                          <ul className="pb-1">
                            {d.equipes.map(({ equipe, notas, conflito }) => (
                              <li key={equipe.id}>
                                <div
                                  className={cn(
                                    "flex items-center pl-9 pr-3 hover:bg-muted",
                                    visiveis?.has(equipe.id) && "bg-accent/60",
                                  )}
                                >
                                  <button
                                    className="grid h-8 w-7 shrink-0 place-items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                                    disabled={!notas}
                                    aria-expanded={equipeAberta(equipe.id) && notas > 0}
                                    aria-label={`${equipeAberta(equipe.id) ? "Fechar" : "Abrir"} notas de ${equipe.nome}`}
                                    title="Ver as notas da equipe"
                                    onClick={() =>
                                      setMudou((m) => ({
                                        ...m,
                                        [`equipe:${equipe.id}`]: !equipeAberta(equipe.id),
                                      }))
                                    }
                                  >
                                    <ChevronRight
                                      className={cn(
                                        "h-3.5 w-3.5 transition-transform",
                                        equipeAberta(equipe.id) && notas > 0 && "rotate-90",
                                      )}
                                    />
                                  </button>
                                  <button
                                    className="flex min-w-0 flex-1 items-center gap-2 rounded py-1.5 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground"
                                    disabled={!notas}
                                    aria-pressed={escolhido([equipe.id])}
                                    title={notas ? `Mostrar só ${equipe.nome}` : "Sem notas"}
                                    onClick={() => {
                                      if (!escolhido([equipe.id]))
                                        setDetalhe({ tipo: "equipe", id: equipe.id });
                                      alternar([equipe.id]);
                                    }}
                                  >
                                    <span
                                      aria-hidden
                                      className={cn(
                                        "h-3 w-3 shrink-0 rounded-[3px]",
                                        !notas && "opacity-40",
                                      )}
                                      style={{ background: corEquipe(equipe.cor) }}
                                    />
                                    <span className="min-w-0 flex-1 truncate">{equipe.nome}</span>
                                    {conflito && (
                                      <TriangleAlert
                                        className="h-3.5 w-3.5 shrink-0 text-destructive"
                                        aria-label="Com conflito"
                                      />
                                    )}
                                    <span className="tabular shrink-0 text-[11px] text-muted-foreground">
                                      {notas} nota{notas === 1 ? "" : "s"}
                                    </span>
                                  </button>
                                </div>
                                {equipeAberta(equipe.id) &&
                                  porEquipe.get(equipe.id) &&
                                  notas > 0 && (
                                    <div className="border-b border-border/60">
                                      <ListaParadas roteiro={porEquipe.get(equipe.id)!} />
                                    </div>
                                  )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
