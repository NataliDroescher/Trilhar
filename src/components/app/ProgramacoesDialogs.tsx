import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarDays, FolderOpen, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtDataIso } from "@/lib/domain/format";
import {
  carregarProgramacao,
  excluirProgramacao,
  listarProgramacoes,
  salvarProgramacao,
  type ProgramacaoResumo,
} from "@/lib/persistence/programacoes";
import { useAppStore } from "@/store/useAppStore";

export function SalvarDialog({
  aberto,
  onOpenChange,
}: {
  aberto: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const programacao = useAppStore((s) => s.programacao);
  const setProgramacao = useAppStore((s) => s.setProgramacao);
  const [nome, setNome] = useState("");
  const [data, setData] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (aberto) {
      setNome(programacao.nome || `Programação ${fmtDataIso(programacao.data)}`);
      setData(programacao.data);
    }
  }, [aberto, programacao]);

  const salvar = async (comoNova: boolean) => {
    setSalvando(true);
    try {
      const s = useAppStore.getState();
      const id = await salvarProgramacao({
        id: comoNova ? null : s.programacao.id,
        nome: nome.trim() || `Programação ${fmtDataIso(data)}`,
        data,
        cfg: s.cfg,
        equipes: s.equipes,
        rotas: s.rotas,
        travadas: s.travadas,
        naoAtendidas: s.naoAtendidas,
        aprovacao: s.aprovacao,
      });
      setProgramacao({ id, nome: nome.trim(), data });
      toast.success("Programação salva");
      onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error("Não foi possível salvar", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Salvar programação</DialogTitle>
          <DialogDescription>
            Guarda equipes, limites, roteiros e não atendidas. As planilhas continuam na sua pasta.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="prog-nome">Nome</Label>
            <Input id="prog-nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="prog-data">Data do atendimento</Label>
            <Input
              id="prog-data"
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter className="gap-2">
          {programacao.id && (
            <Button variant="outline" onClick={() => salvar(true)} disabled={salvando}>
              Salvar como nova
            </Button>
          )}
          <Button onClick={() => salvar(false)} disabled={salvando || !data}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
            {programacao.id ? "Atualizar" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AbrirDialog({
  aberto,
  onOpenChange,
}: {
  aberto: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [lista, setLista] = useState<ProgramacaoResumo[] | null>(null);
  const [abrindo, setAbrindo] = useState<string | null>(null);
  const carregar = useAppStore((s) => s.carregarProgramacao);

  useEffect(() => {
    if (!aberto) return;
    setLista(null);
    listarProgramacoes()
      .then(setLista)
      .catch((e) => {
        toast.error("Não foi possível listar", {
          description: e instanceof Error ? e.message : String(e),
        });
        setLista([]);
      });
  }, [aberto]);

  const abrir = async (id: string) => {
    setAbrindo(id);
    try {
      const p = await carregarProgramacao(id);
      carregar(p);
      const ds = useAppStore.getState().dataset;
      const ids = Object.values(p.rotas).flat();
      const faltando = ds ? ids.filter((x) => !ds.paradas.some((q) => q.id === x)).length : 0;
      toast.success(`“${p.programacao.nome}” aberta`, {
        description: !ds
          ? "Carregue a pasta de planilhas para ver os pontos no mapa."
          : faltando
            ? `${faltando} equipamento(s) da programação não estão mais pendentes nas planilhas.`
            : undefined,
      });
      onOpenChange(false);
    } catch (e) {
      toast.error("Não foi possível abrir", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setAbrindo(null);
    }
  };

  const excluir = async (id: string) => {
    try {
      await excluirProgramacao(id);
      setLista((l) => l?.filter((x) => x.id !== id) ?? null);
      if (useAppStore.getState().programacao.id === id)
        useAppStore.getState().setProgramacao({ id: null });
    } catch (e) {
      toast.error("Não foi possível excluir", {
        description: e instanceof Error ? e.message : String(e),
      });
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Abrir programação</DialogTitle>
          <DialogDescription>
            Reabre equipes e roteiros salvos. Os pontos vêm das planilhas carregadas.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-1.5 overflow-y-auto">
          {lista === null && (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
            </div>
          )}
          {lista?.length === 0 && (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Nenhuma programação salva ainda.
            </div>
          )}
          {lista?.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-md border px-3 py-2">
              <CalendarDays className="h-4 w-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{p.nome}</div>
                <div className="text-xs text-muted-foreground">
                  {fmtDataIso(p.data_programacao)} · {p.resumo?.equipes ?? 0} equipes ·{" "}
                  {p.resumo?.paradas ?? 0} paradas
                  {p.resumo?.naoAtendidas ? ` · ${p.resumo.naoAtendidas} não atendidas` : ""}
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => abrir(p.id)}
                disabled={!!abrindo}
              >
                {abrindo === p.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FolderOpen className="h-4 w-4" />
                )}{" "}
                Abrir
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                aria-label="Excluir"
                onClick={() => excluir(p.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
