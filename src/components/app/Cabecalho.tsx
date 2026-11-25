import { perfilPorId } from "@/lib/scheduling/perfis";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FolderOpen,
  FolderSearch,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  Route,
  Save,
  Sheet,
  Sun,
  Users,
  FilePlus2,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { exportarExcel } from "@/lib/export/exportExcel";
import { useFonteDados } from "@/hooks/useFonteDados";
import { useParadasPorId, useRoteiros } from "@/hooks/useRoteiro";
import { useTema } from "@/hooks/useTema";
import { useAppStore } from "@/store/useAppStore";
import { useAuthStore } from "@/store/useAuthStore";
import { AutoRoteirizarDialog } from "./AutoRoteirizarDialog";
import { EquipesEditor } from "./EquipesEditor";
import { AbrirDialog, SalvarDialog } from "./ProgramacoesDialogs";
import { ConfigPopover } from "./ConfigPopover";
import { InputArquivos, type InputArquivosHandle } from "./InputArquivos";

export function Cabecalho() {
  const dataset = useAppStore((s) => s.dataset);
  const diagnostico = useAppStore((s) => s.diagnostico);
  const programacao = useAppStore((s) => s.programacao);
  const setProgramacao = useAppStore((s) => s.setProgramacao);
  const setDiagAberto = useAppStore((s) => s.setDiagnosticoAberto);
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const criterioAtivo = useAppStore((s) => s.criterioAtivo);
  const opcaoAlternativa = useAppStore((s) => s.opcaoAlternativa);
  const alternarComparacao = useAppStore((s) => s.alternarComparacao);
  const cfg = useAppStore((s) => s.cfg);
  const novaProgramacao = useAppStore((s) => s.novaProgramacao);
  const user = useAuthStore((s) => s.user);
  const abrirLogin = useAuthStore((s) => s.abrirLogin);
  const { fonte, abrirPasta, usarExemplo, recarregar } = useFonteDados();
  const roteiros = useRoteiros();
  const porId = useParadasPorId();
  const queryClient = useQueryClient();
  const { escuro, alternar } = useTema();
  const inputs = useRef<InputArquivosHandle>(null);
  const [auto, setAuto] = useState(false);
  const [equipesAberto, setEquipesAberto] = useState(false);
  const [salvar, setSalvar] = useState(false);
  const [abrir, setAbrir] = useState(false);
  const avisos = diagnostico?.itens.filter((i) => i.severidade !== "info").length ?? 0;

  const exigirLogin = (acao: () => void) => () => (user ? acao() : abrirLogin(true));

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

  const sair = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    toast("Você saiu da conta");
  };

  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-header-border bg-header px-3 py-2 text-header-foreground sm:px-4">
      <div className="flex items-center gap-2.5 pr-2">
        <div className="grid h-8 w-8 place-items-center rounded-md bg-signal text-signal-foreground">
          <Route className="h-[18px] w-[18px]" strokeWidth={2.5} />
        </div>
        <div className="leading-tight">
          <div className="font-display text-[15px] font-bold tracking-tight">
            Roteirizador de Notas
          </div>
          <div className="text-[11px] text-header-muted">
            {fonte ? fonte.nome : "Nenhuma pasta carregada"}
            {programacao.id && ` · ${programacao.nome}`}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="headerOutline" size="sm">
              <FolderSearch className="h-4 w-4" /> Dados{" "}
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuItem onClick={() => abrirPasta(() => inputs.current?.abrirPasta())}>
              <FolderOpen className="h-4 w-4" /> Selecionar pasta…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => inputs.current?.abrirArquivos()}>
              <FileSpreadsheet className="h-4 w-4" /> Selecionar arquivos .xlsx…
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
        <Button
          variant="header"
          size="sm"
          onClick={recarregar}
          disabled={!fonte}
          title="Recarregar dados"
        >
          <RefreshCw className="h-4 w-4" />{" "}
          <span className="hidden 2xl:inline">Recarregar dados</span>
        </Button>
        {diagnostico && (
          <Button
            variant="header"
            size="sm"
            onClick={() => setDiagAberto(true)}
            title="Diagnóstico de dados"
          >
            <AlertTriangle className={avisos ? "h-4 w-4 text-signal" : "h-4 w-4"} />
            <span className="hidden 2xl:inline">Diagnóstico</span>
            {avisos > 0 && (
              <span className="tabular rounded bg-signal px-1 text-[10px] font-bold text-signal-foreground">
                {avisos}
              </span>
            )}
          </Button>
        )}
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-1">
        {criterioAtivo && (
          <span className="hidden rounded-full bg-header-border px-2 py-1 text-[10px] font-semibold sm:inline">
            {perfilPorId(criterioAtivo).nome}
          </span>
        )}
        {opcaoAlternativa && (
          <Button
            variant="header"
            size="sm"
            onClick={alternarComparacao}
            title="Alternar para a outra opção"
          >
            <ArrowLeftRight className="h-4 w-4" />
            <span className="hidden xl:inline">Alternar opção</span>
          </Button>
        )}
        <label className="hidden items-center gap-1.5 text-xs text-header-muted sm:flex">
          <span className="hidden 2xl:inline">Atendimento</span>
          <Input
            type="date"
            value={programacao.data}
            onChange={(e) => e.target.value && setProgramacao({ data: e.target.value })}
            className="h-8 w-[136px] border-header-border bg-transparent text-xs text-header-foreground [color-scheme:dark]"
            aria-label="Data do atendimento"
          />
        </label>
        <Button variant="header" size="sm" onClick={() => setEquipesAberto(true)}>
          <Users className="h-4 w-4" /> <span className="hidden lg:inline">Equipes</span>
        </Button>
        <Button variant="signal" size="sm" onClick={() => setAuto(true)} disabled={!dataset}>
          <Route className="h-4 w-4" /> <span className="sm:hidden">Roteirizar</span>
          <span className="hidden sm:inline">Roteirizar automaticamente</span>
        </Button>
        <Button
          variant="header"
          size="sm"
          onClick={exportar}
          disabled={!dataset}
          title="Exportar para Excel"
        >
          <Download className="h-4 w-4" /> <span className="hidden xl:inline">Exportar</span>
        </Button>
        <Button
          variant="header"
          size="sm"
          onClick={exigirLogin(() => setSalvar(true))}
          title="Salvar programação"
        >
          <Save className="h-4 w-4" /> <span className="hidden xl:inline">Salvar</span>
        </Button>
        <Button
          variant="header"
          size="sm"
          onClick={exigirLogin(() => setAbrir(true))}
          title="Abrir programação"
        >
          <FolderOpen className="h-4 w-4" /> <span className="hidden xl:inline">Abrir</span>
        </Button>
        <ConfigPopover />
        <Button
          variant="header"
          size="icon"
          onClick={alternar}
          aria-label={escuro ? "Usar tema claro" : "Usar tema escuro"}
        >
          {escuro ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="header" size="icon" aria-label="Conta">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                  {(user.email ?? "?").slice(0, 1).toUpperCase()}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="max-w-56 truncate text-xs font-normal text-muted-foreground">
                {user.email}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={novaProgramacao}>
                <FilePlus2 className="h-4 w-4" /> Nova programação
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={sair}>
                <LogOut className="h-4 w-4" /> Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button variant="headerOutline" size="sm" onClick={() => abrirLogin(true)}>
            <LogIn className="h-4 w-4" /> Entrar
          </Button>
        )}
      </div>

      <InputArquivos ref={inputs} />
      <AutoRoteirizarDialog aberto={auto} onOpenChange={setAuto} />
      <SalvarDialog aberto={salvar} onOpenChange={setSalvar} />
      <AbrirDialog aberto={abrir} onOpenChange={setAbrir} />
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
    </header>
  );
}
