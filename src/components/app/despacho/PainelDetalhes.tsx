import { useState } from "react";
import {
  ArrowLeft,
  CircleCheck,
  Lock,
  LockOpen,
  PanelRightClose,
  Send,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { corEquipe, fmtData, fmtDuracao, minParaHoraSafe } from "@/lib/domain/format";
import type { Parada } from "@/lib/domain/types";
import { useConflitos } from "@/hooks/useDespacho";
import { useAtribuicoes, useParadasPorId, useRoteiros } from "@/hooks/useRoteiro";
import { useAppStore } from "@/store/useAppStore";
import { BannerPrevia } from "../AcoesRegiao";
import { AvisosDia } from "../AvisosDia";
import { DestinarDialog } from "../DestinarDialog";
import { CartaoEquipe, NaoAtendidas } from "../PainelRoteiros";
import { EquipeChip, PrioridadeBadge } from "../PrioridadeBadge";
import { RiscoClima } from "../RiscoClima";

/** Painel da direita: nota ou equipe escolhida; sem escolha, conflitos e avisos do dia. */
export function PainelDetalhes() {
  const detalhe = useAppStore((s) => s.detalhe);
  const setDetalhe = useAppStore((s) => s.setDetalhe);
  const setPainel = useAppStore((s) => s.setPainel);
  const visao = useAppStore((s) => s.visao);
  const porId = useParadasPorId();
  const roteiros = useRoteiros();
  const conflitos = useConflitos();
  const nota = detalhe?.tipo === "nota" ? porId.get(detalhe.id) : undefined;
  const roteiro =
    detalhe?.tipo === "equipe" ? roteiros.find((r) => r.equipe.id === detalhe.id) : undefined;

  return (
    <aside aria-label="Detalhes" className="flex h-full min-h-0 flex-col bg-card">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-3">
        {nota || roteiro ? (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 h-8 px-2 text-xs"
            onClick={() => setDetalhe(null)}
          >
            <ArrowLeft className="h-4 w-4" /> Conflitos e avisos
          </Button>
        ) : (
          <h2 className="text-sm font-semibold">Equipes com conflito</h2>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto h-8 w-8"
          aria-label="Recolher detalhes"
          title="Recolher detalhes"
          onClick={() => setPainel("detalhes", false)}
        >
          <PanelRightClose className="h-4 w-4" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {nota ? (
          <DetalheNota key={nota.id} parada={nota} />
        ) : roteiro ? (
          <div className="p-3">
            <CartaoEquipe key={roteiro.equipe.id} roteiro={roteiro} />
            <Conflitos lista={conflitos.get(roteiro.equipe.id)?.map((c) => c.texto) ?? []} />
          </div>
        ) : (
          <>
            {conflitos.size === 0 ? (
              <p className="flex items-start gap-2 border-b px-4 py-3 text-xs text-muted-foreground">
                <CircleCheck className="h-4 w-4 shrink-0 text-success" />
                Nenhuma equipe com conflito. Clique em uma nota ou equipe para ver os detalhes aqui.
              </p>
            ) : (
              <ul className="border-b">
                {roteiros
                  .filter((r) => conflitos.has(r.equipe.id))
                  .map((r) => (
                    <li key={r.equipe.id} className="border-b border-border/60 last:border-0">
                      <button
                        className="w-full px-4 py-2.5 text-left text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={() => setDetalhe({ tipo: "equipe", id: r.equipe.id })}
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                            style={{ background: corEquipe(r.equipe.cor) }}
                          />
                          {r.equipe.nome}
                        </span>
                        {conflitos.get(r.equipe.id)!.map((c, i) => (
                          <span key={i} className="mt-0.5 block text-destructive">
                            {c.texto}
                          </span>
                        ))}
                      </button>
                    </li>
                  ))}
              </ul>
            )}
            {visao !== "grade" && (
              <>
                {visao === "cronograma" && <BannerPrevia compacto />}
                <RiscoClima />
                <AvisosDia />
                <div className="p-3">
                  <NaoAtendidas />
                </div>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function Conflitos({ lista }: { lista: string[] }) {
  if (!lista.length) return null;
  return (
    <ul className="mt-3 space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive">
      {lista.map((t, i) => (
        <li key={i} className="flex gap-1.5">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {t}
        </li>
      ))}
    </ul>
  );
}

function DetalheNota({ parada: p }: { parada: Parada }) {
  const atrib = useAtribuicoes().get(p.id);
  const roteiro = useRoteiros().find((r) => r.equipe.id === atrib?.equipeId);
  const conflitos = useConflitos().get(atrib?.equipeId ?? "");
  const fora = useAppStore((s) => s.naoAtendidas.find((n) => n.idEquipamento === p.id));
  const travada = useAppStore((s) => !!s.travadas[p.id]);
  const alternarTrava = useAppStore((s) => s.alternarTrava);
  const remover = useAppStore((s) => s.removerAtribuicao);
  const setDetalhe = useAppStore((s) => s.setDetalhe);
  const temEquipe = useAppStore((s) => s.equipes.length > 0);
  const [destinar, setDestinar] = useState(false);
  const trecho = atrib ? roteiro?.metricas.trechos[atrib.ordem - 1] : undefined;
  const local = [p.bairro?.nome, p.cidade?.nome].filter(Boolean).join(", ");

  return (
    <div className="space-y-3 p-4 text-xs">
      <div>
        <div className="flex items-center gap-2">
          <PrioridadeBadge prioridade={p.prioridade} />
          <h2 className="tabular text-base font-semibold">{p.id}</h2>
        </div>
        <p className="mt-1 text-sm">{p.descricao}</p>
        <p className="mt-0.5 text-muted-foreground">{p.endereco}</p>
        {local && <p className="text-muted-foreground">{local}</p>}
      </div>

      <div className="rounded-lg border p-3">
        {roteiro && atrib ? (
          <>
            <button
              className="rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setDetalhe({ tipo: "equipe", id: roteiro.equipe.id })}
              title="Ver o roteiro da equipe"
            >
              <EquipeChip
                nome={`${atrib.ordem}ª parada · ${roteiro.equipe.nome}`}
                cor={corEquipe(roteiro.equipe.cor)}
              />
            </button>
            {trecho && (
              <p className="tabular mt-2 text-muted-foreground">
                Chegada {minParaHoraSafe(trecho.chegadaMin)} · saída{" "}
                {minParaHoraSafe(trecho.saidaMin)}
              </p>
            )}
          </>
        ) : (
          <p className="font-medium">
            Sem equipe{fora ? `: ${fora.motivo.toLowerCase()}` : ""}
            {fora?.detalhes?.length ? (
              <span className="mt-1 block font-normal text-muted-foreground">
                {fora.detalhes.slice(0, 4).join(" · ")}
              </span>
            ) : null}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            className="h-8 text-xs"
            disabled={!temEquipe}
            onClick={() => setDestinar(true)}
          >
            <Send className="h-3.5 w-3.5" /> {atrib ? "Trocar equipe" : "Destinar para equipe"}
          </Button>
          {atrib && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => alternarTrava(p.id)}
              >
                {travada ? <LockOpen className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                {travada ? "Destravar" : "Travar"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => remover([p.id])}
              >
                <Undo2 className="h-3.5 w-3.5" /> Tirar da equipe
              </Button>
            </>
          )}
        </div>
      </div>
      <Conflitos
        lista={conflitos?.filter((c) => c.visitas.includes(p.id)).map((c) => c.texto) ?? []}
      />

      <div>
        <h3 className="font-semibold">
          {p.notas.length} nota{p.notas.length > 1 ? "s" : ""} · {fmtDuracao(p.tempoMin)}
        </h3>
        <ul className="mt-1.5 space-y-1.5">
          {p.notas.map((n) => (
            <li key={n.id} className="rounded-md border px-2.5 py-2">
              <div className="flex items-center gap-2">
                <PrioridadeBadge prioridade={n.prioridade} />
                <span className="tabular font-semibold">{n.id}</span>
                <span className="tabular ml-auto text-muted-foreground">
                  {fmtDuracao(n.tempoMin)}
                </span>
              </div>
              <div className="mt-1">{n.tipoServico}</div>
              <div className="text-muted-foreground">Aberta em {fmtData(n.dataAbertura)}</div>
            </li>
          ))}
        </ul>
      </div>
      <DestinarDialog aberto={destinar} onOpenChange={setDestinar} ids={[p.id]} />
    </div>
  );
}
