import { useRef, useState } from "react";
import {
  AlertTriangle,
  ClipboardList,
  CloudSun,
  Construction,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Moon,
  RefreshCw,
  Route,
  Sheet,
  Sun,
  Users,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFonteDados } from "@/hooks/useFonteDados";
import { useTema } from "@/hooks/useTema";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";
import { EquipesEditor } from "../EquipesEditor";
import { InputArquivos, type InputArquivosHandle } from "../InputArquivos";

const ITEM =
  "relative flex w-full flex-1 flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium leading-tight text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted data-[state=open]:text-foreground md:flex-none";

/** Navegação principal: à esquerda no computador, faixa abaixo do cabeçalho no celular. */
export function MenuLateral() {
  const diagnostico = useAppStore((s) => s.diagnostico);
  const setDiagAberto = useAppStore((s) => s.setDiagnosticoAberto);
  const abrirCadastros = useAppStore((s) => s.abrirCadastros);
  const setVisao = useAppStore((s) => s.setVisao);
  const setDetalhe = useAppStore((s) => s.setDetalhe);
  const { fonte, abrirPasta, usarExemplo, recarregar } = useFonteDados();
  const { escuro, alternar } = useTema();
  const inputs = useRef<InputArquivosHandle>(null);
  const [equipesAberto, setEquipesAberto] = useState(false);
  const avisos = diagnostico?.itens.filter((i) => i.severidade !== "info").length ?? 0;

  return (
    <nav
      aria-label="Menu principal"
      className="flex shrink-0 gap-1 border-b bg-card p-1 md:w-[76px] md:flex-col md:border-b-0 md:border-r md:p-1.5"
    >
      <button
        className={cn(ITEM, "bg-accent text-accent-foreground hover:bg-accent")}
        aria-current="page"
        onClick={() => {
          setVisao("mapa");
          setDetalhe(null);
        }}
      >
        <Route className="h-5 w-5" /> Despacho
      </button>
      <button className={ITEM} onClick={() => setEquipesAberto(true)}>
        <Users className="h-5 w-5" /> Equipes
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className={ITEM}>
            <CloudSun className="h-5 w-5" /> Clima e vias
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="w-64">
          <DropdownMenuItem onClick={() => abrirCadastros("clima")}>
            <CloudSun className="h-4 w-4" /> Regras de clima
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => abrirCadastros("deslocamento")}>
            <Construction className="h-4 w-4" /> Vias fechadas e deslocamento
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className={ITEM}>
            <FileSpreadsheet className="h-5 w-5" /> Planilhas
            {avisos > 0 && (
              <span
                className="tabular absolute right-1 top-1 rounded bg-signal px-1 text-[10px] font-bold text-signal-foreground"
                title={`${avisos} aviso(s) no diagnóstico`}
              >
                {avisos}
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="w-64">
          <DropdownMenuItem onClick={() => abrirPasta(() => inputs.current?.abrirPasta())}>
            <FolderOpen className="h-4 w-4" /> Selecionar pasta…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => inputs.current?.abrirArquivos()}>
            <FileSpreadsheet className="h-4 w-4" /> Selecionar arquivos .xlsx…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={recarregar} disabled={!fonte}>
            <RefreshCw className="h-4 w-4" /> Recarregar dados
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setDiagAberto(true)} disabled={!diagnostico}>
            <AlertTriangle className="h-4 w-4" /> Diagnóstico de dados
            {avisos > 0 && <span className="tabular ml-auto text-xs">{avisos}</span>}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={usarExemplo}>
            <Sheet className="h-4 w-4" /> Usar planilhas de exemplo
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/exemplo/planilhas-exemplo.zip" download>
              <Download className="h-4 w-4" /> Baixar planilhas de exemplo (.zip)
            </a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button className={ITEM} onClick={() => abrirCadastros("equipes")}>
        <ClipboardList className="h-5 w-5" /> Cadastros
      </button>
      <button
        className={cn(ITEM, "md:mt-auto")}
        onClick={alternar}
        aria-label={escuro ? "Usar tema claro" : "Usar tema escuro"}
      >
        {escuro ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        {escuro ? "Claro" : "Escuro"}
      </button>

      <InputArquivos ref={inputs} />
      <Dialog open={equipesAberto} onOpenChange={setEquipesAberto}>
        <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col">
          <DialogHeader>
            <DialogTitle>Equipes</DialogTitle>
            <DialogDescription>
              Marque quem trabalha amanhã, ajuste os limites ou cadastre equipes manualmente.
            </DialogDescription>
          </DialogHeader>
          <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 pb-1">
            <EquipesEditor />
          </div>
        </DialogContent>
      </Dialog>
    </nav>
  );
}
