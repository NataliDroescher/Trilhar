import { useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  Columns2,
  Download,
  FilePlus2,
  FolderOpen,
  MoreHorizontal,
  Route,
  Save,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { exportarExcel } from "@/lib/export/exportExcel";
import type { SituacaoProgramacao } from "@/lib/despacho/aprovacao";
import { useSituacao } from "@/hooks/useDespacho";
import { useParadasPorId, useRoteiros } from "@/hooks/useRoteiro";
import { useAppStore, type VisaoDespacho } from "@/store/useAppStore";
import { cn } from "@/lib/utils";
import { AutoRoteirizarDialog } from "./AutoRoteirizarDialog";
import { ProgramarDiasDialog } from "./ProgramarDiasDialog";
import { AbrirDialog, SalvarDialog } from "./ProgramacoesDialogs";
import { ConfigPopover } from "./ConfigPopover";
import { FiltroEquipe } from "./FiltroEquipe";
import { Marca, SLOGAN } from "./Marca";
import { BotaoAprovar } from "./despacho/BotaoAprovar";
import { CompararDialog } from "./despacho/CompararDialog";

const VISOES: { id: VisaoDespacho; nome: string }[] = [
  { id: "mapa", nome: "Mapa" },
  { id: "cronograma", nome: "Cronograma" },
  { id: "grade", nome: "Grade" },
];

const SITUACAO: Record<SituacaoProgramacao, string> = {
  vazia: "",
  sugestao: "Sugestão, ainda não aprovada",
  rascunho: "Rascunho, ainda não aprovada",
  alterada: "Alterada depois de aprovada",
  aprovada: "Programação aprovada",
};

export function Cabecalho() {
  const dataset = useAppStore((s) => s.dataset);
  const fonte = useAppStore((s) => s.fonte);
  const programacao = useAppStore((s) => s.programacao);
  const setProgramacao = useAppStore((s) => s.setProgramacao);
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const opcaoAlternativa = useAppStore((s) => s.opcaoAlternativa);
  const cfg = useAppStore((s) => s.cfg);
  const visao = useAppStore((s) => s.visao);
  const setVisao = useAppStore((s) => s.setVisao);
  const novaProgramacao = useAppStore((s) => s.novaProgramacao);
  const roteiros = useRoteiros();
  const porId = useParadasPorId();
  const situacao = useSituacao();
  const [auto, setAuto] = useState(false);
  const [variosDias, setVariosDias] = useState(false);
  const [salvar, setSalvar] = useState(false);
  const [abrir, setAbrir] = useState(false);
  const [comparar, setComparar] = useState(false);

  const exportar = () => {
    if (!roteiros.some((r) => r.paradas.length)) {
      toast.error("Nenhum roteiro para exportar ainda");
      return;
    }
    exportarExcel({
      roteiros,
      naoAtendidas,
      paradas: porId,
      cfg,
      nomeProgramacao: programacao.nome,
      dataProgramacao: programacao.data,
    });
  };

  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-header-border bg-header px-3 py-2 text-header-foreground sm:px-4">
      <div className="flex items-center gap-2.5" title={SLOGAN}>
        <Marca />
        <div className="hidden max-w-[180px] truncate text-[11px] text-header-muted min-[1400px]:block">
          {fonte ? fonte.nome : "Nenhuma pasta carregada"}
          {programacao.id && ` · ${programacao.nome}`}
        </div>
      </div>

      <Input
        type="date"
        value={programacao.data}
        onChange={(e) => e.target.value && setProgramacao({ data: e.target.value })}
        className="h-8 w-[136px] border-header-border bg-transparent text-xs text-header-foreground [color-scheme:dark]"
        aria-label="Data do atendimento"
        title="Data do atendimento"
      />

      <div
        role="group"
        aria-label="Visão da tela"
        className="hidden rounded-lg border border-header-border p-0.5 md:flex"
      >
        {VISOES.map((v) => (
          <button
            key={v.id}
            aria-pressed={visao === v.id}
            onClick={() => setVisao(v.id)}
            className={cn(
              "h-7 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-muted",
              visao === v.id
                ? "bg-header-foreground text-header"
                : "text-header-foreground hover:bg-header-border/70",
            )}
          >
            {v.nome}
          </button>
        ))}
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        {SITUACAO[situacao] && (
          <span className="hidden text-xs text-header-muted min-[1400px]:inline" role="status">
            {SITUACAO[situacao]}
          </span>
        )}
        {opcaoAlternativa && (
          <Button
            variant="headerOutline"
            size="sm"
            onClick={() => setComparar(true)}
            title="Ver as duas opções lado a lado"
          >
            <Columns2 className="h-4 w-4" /> <span className="hidden lg:inline">Comparar</span>
          </Button>
        )}
        <FiltroEquipe />
        <Button
          variant={situacao === "vazia" ? "signal" : "headerOutline"}
          size="sm"
          onClick={() => setAuto(true)}
          disabled={!dataset}
          title="Roteirizar automaticamente"
        >
          <Route className="h-4 w-4" /> Roteirizar
        </Button>
        <BotaoAprovar variant={situacao === "vazia" ? "headerOutline" : "signal"} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="header" size="sm">
              <MoreHorizontal className="h-4 w-4" /> Mais
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onClick={() => setVariosDias(true)} disabled={!dataset}>
              <CalendarDays className="h-4 w-4" /> Programar vários dias
            </DropdownMenuItem>
            <DropdownMenuItem onClick={exportar} disabled={!dataset}>
              <Download className="h-4 w-4" /> Exportar para Excel
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setSalvar(true)}>
              <Save className="h-4 w-4" /> Salvar programação
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setAbrir(true)}>
              <FolderOpen className="h-4 w-4" /> Abrir programação
            </DropdownMenuItem>
            <DropdownMenuItem onClick={novaProgramacao}>
              <FilePlus2 className="h-4 w-4" /> Nova programação
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ConfigPopover />
      </div>

      <AutoRoteirizarDialog aberto={auto} onOpenChange={setAuto} />
      <ProgramarDiasDialog aberto={variosDias} onOpenChange={setVariosDias} />
      <SalvarDialog aberto={salvar} onOpenChange={setSalvar} />
      <AbrirDialog aberto={abrir} onOpenChange={setAbrir} />
      <CompararDialog aberto={comparar} onOpenChange={setComparar} />
    </header>
  );
}
