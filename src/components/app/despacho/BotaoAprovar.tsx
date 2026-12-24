import { useState } from "react";
import { BadgeCheck, CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fmtDataIso, fmtKm } from "@/lib/domain/format";
import { impedeAprovacao } from "@/lib/despacho/conflitos";
import { useConflitos, useSituacao } from "@/hooks/useDespacho";
import { useAtribuicoes, useParadas, useRoteiros } from "@/hooks/useRoteiro";
import { useAppStore } from "@/store/useAppStore";

/** Aprova a programação do dia depois de um resumo. Só o planejador aprova. */
export function BotaoAprovar({ variant = "signal" }: { variant?: ButtonProps["variant"] }) {
  const situacao = useSituacao();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button
        variant={variant}
        size="sm"
        onClick={() => setAberto(true)}
        disabled={situacao === "vazia" || situacao === "aprovada"}
      >
        <BadgeCheck className="h-4 w-4" />
        <span>
          {situacao === "aprovada" ? "Aprovada" : "Aprovar"}
          {situacao !== "aprovada" && <span className="hidden xl:inline"> programação</span>}
        </span>
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        {aberto && <Conteudo fechar={() => setAberto(false)} />}
      </Dialog>
    </>
  );
}

function Conteudo({ fechar }: { fechar: () => void }) {
  const roteiros = useRoteiros();
  const conflitos = useConflitos();
  const paradas = useParadas();
  const atrib = useAtribuicoes();
  const data = useAppStore((s) => s.programacao.data);
  const aprovar = useAppStore((s) => s.aprovarProgramacao);
  const comNota = roteiros.filter((r) => r.paradas.length);
  const notas = comNota.reduce((t, r) => t + r.metricas.servicos, 0);
  const km = comNota.reduce((t, r) => t + r.metricas.kmTotal, 0);
  const fora = paradas.filter((p) => !atrib.has(p.id));
  const notasFora = fora.reduce((t, p) => t + p.notas.length, 0);
  const p1Fora = fora.filter((p) => p.prioridade <= 1).length;
  const impedida = impedeAprovacao(conflitos);
  const nome = new Map(roteiros.map((r) => [r.equipe.id, r.equipe.nome]));

  const verConflitos = () => {
    const s = useAppStore.getState();
    s.setDetalhe(null);
    s.setPainel("detalhes", true);
    s.setSoConflitos(true);
    fechar();
  };

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Aprovar programação de {fmtDataIso(data)}</DialogTitle>
        <DialogDescription>
          Confira o resumo. Se o roteiro mudar depois, será preciso aprovar de novo.
        </DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <Item rotulo="Equipes com nota" valor={String(comNota.length)} />
        <Item rotulo="Notas programadas" valor={String(notas)} />
        <Item rotulo="Distância total" valor={fmtKm(km)} />
        <Item rotulo="Notas sem equipe" valor={String(notasFora)} />
      </dl>
      {p1Fora > 0 && (
        <p className="flex items-start gap-2 text-sm">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          {p1Fora} equipamento(s) com P1 ainda sem equipe.
        </p>
      )}
      {conflitos.size > 0 && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <p className="font-semibold text-destructive">
            {impedida
              ? "Resolva os conflitos antes de aprovar"
              : `${conflitos.size} equipe(s) fora dos limites`}
          </p>
          {impedida && (
            <p className="mt-1 text-xs text-muted-foreground">
              Rotas que se cruzam e duas equipes na mesma cidade ou bairro não são permitidas.
            </p>
          )}
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs">
            {[...conflitos].map(([id, lista]) => (
              <li key={id}>
                <b>{nome.get(id) ?? id}</b>: {lista.map((c) => c.texto).join("; ")}
              </li>
            ))}
          </ul>
        </div>
      )}
      <DialogFooter className="gap-2">
        {conflitos.size > 0 && (
          <Button variant={impedida ? "default" : "outline"} onClick={verConflitos}>
            Ver conflitos
          </Button>
        )}
        {!impedida && (
          <Button
            onClick={() => {
              aprovar();
              fechar();
              toast.success("Programação aprovada", {
                description: 'Para guardar uma cópia, use "Salvar" no menu Mais.',
              });
            }}
          >
            <BadgeCheck className="h-4 w-4" /> Aprovar
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}

function Item({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="tabular text-lg font-semibold">{valor}</dd>
    </div>
  );
}
