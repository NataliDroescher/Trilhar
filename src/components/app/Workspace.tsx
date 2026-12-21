import { lazy, Suspense, useEffect, useRef } from "react";
import { Download, FileSpreadsheet, FolderOpen, Loader2, Sheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ARQUIVOS_ESPERADOS } from "@/lib/excel/normalize";
import { useFonteDados } from "@/hooks/useFonteDados";
import { useRemarcacaoClima } from "@/hooks/useRemarcacaoClima";
import { useTerritorio } from "@/hooks/useTerritorio";
import { useViasFechadas } from "@/hooks/useViasFechadas";
import { useClimaDoDia } from "@/hooks/useClimaDoDia";
import { useMatrizAutomatica } from "@/hooks/useMatrizAutomatica";
import { useAppStore } from "@/store/useAppStore";
import { Cabecalho } from "./Cabecalho";
import { Marca } from "./Marca";
import { PainelNotas } from "./PainelNotas";
import { PainelRoteiros } from "./PainelRoteiros";
import { DiagnosticoDialog } from "./DiagnosticoDialog";
import { ImpressaoRoteiro } from "./ImpressaoRoteiro";
import { CadastrosDialog } from "./cadastros/CadastrosDialog";
import { InputArquivos, type InputArquivosHandle } from "./InputArquivos";

const MapaNotas = lazy(() => import("./MapaNotas"));

export function Workspace() {
  const dataset = useAppStore((s) => s.dataset);
  const carregando = useAppStore((s) => s.carregando);
  const aba = useAppStore((s) => s.abaLateral);
  const setAba = useAppStore((s) => s.setAbaLateral);
  const rotas = useAppStore((s) => s.rotas);
  const nRoteirizadas = Object.values(rotas).reduce((s, v) => s + v.length, 0);

  useEffect(() => {
    void useAppStore.persist.rehydrate();
  }, []);
  useMatrizAutomatica();
  useClimaDoDia();
  useRemarcacaoClima();
  useTerritorio();
  useViasFechadas();

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-dvh flex-col overflow-hidden bg-background">
        <Cabecalho />
        <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
          <aside className="flex h-[45vh] w-full shrink-0 flex-col border-t bg-card md:h-auto md:w-[400px] md:border-r md:border-t-0">
            {dataset ? (
              <Tabs
                value={aba}
                onValueChange={(v) => setAba(v as typeof aba)}
                className="flex min-h-0 flex-1 flex-col gap-0"
              >
                <div className="border-b px-4 pt-3">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="notas">Notas</TabsTrigger>
                    <TabsTrigger value="roteiros">
                      Roteiros por equipe
                      {nRoteirizadas > 0 && (
                        <span className="tabular ml-1.5 rounded bg-primary px-1 text-[10px] text-primary-foreground">
                          {nRoteirizadas}
                        </span>
                      )}
                    </TabsTrigger>
                  </TabsList>
                  <div className="h-3" />
                </div>
                <TabsContent
                  value="notas"
                  className="mt-0 min-h-0 flex-1 data-[state=inactive]:hidden"
                >
                  <PainelNotas />
                </TabsContent>
                <TabsContent
                  value="roteiros"
                  className="mt-0 min-h-0 flex-1 data-[state=inactive]:hidden"
                >
                  <PainelRoteiros />
                </TabsContent>
              </Tabs>
            ) : (
              <PainelVazio />
            )}
          </aside>
          <main className="relative isolate z-0 min-h-0 flex-1">
            <Suspense fallback={<div className="h-full w-full animate-pulse bg-muted" />}>
              <MapaNotas />
            </Suspense>
            {!dataset && !carregando && <BoasVindas />}
            {carregando && (
              <div className="absolute inset-0 z-[600] grid place-items-center bg-background/60 backdrop-blur-[2px]">
                <div className="flex items-center gap-3 rounded-xl border bg-card px-5 py-4 shadow-float">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  <span className="text-sm font-medium">{carregando}</span>
                </div>
              </div>
            )}
          </main>
        </div>
        <DiagnosticoDialog />
        <ImpressaoRoteiro />
        <CadastrosDialog />
      </div>
    </TooltipProvider>
  );
}

function PainelVazio() {
  return (
    <div className="flex flex-1 flex-col justify-center gap-3 px-6 text-sm text-muted-foreground">
      <div className="font-display text-base font-semibold text-foreground">
        Planilhas esperadas na pasta
      </div>
      <ul className="space-y-1.5">
        {ARQUIVOS_ESPERADOS.map((a) => (
          <li key={a.tipo} className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-primary" />
            <span className="tabular text-foreground">{a.nome}</span>
            {!a.obrigatorio && <span className="text-xs">(opcional)</span>}
          </li>
        ))}
      </ul>
      <p className="text-xs leading-relaxed">
        Os nomes são reconhecidos sem diferenciar maiúsculas e acentos. Nada é enviado ao servidor:
        a leitura acontece no seu navegador.
      </p>
    </div>
  );
}

function BoasVindas() {
  const { abrirPasta, usarExemplo } = useFonteDados();
  const inputs = useRef<InputArquivosHandle>(null);
  return (
    <div className="absolute inset-0 z-[550] grid place-items-center bg-background/55 p-4 backdrop-blur-[3px]">
      <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-float">
        <Marca tamanho="lg" slogan className="mb-5" />
        <div className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
          Programação do dia seguinte
        </div>
        <h1 className="font-display text-2xl font-bold leading-tight">
          Carregue as planilhas e roteirize as notas por equipe
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Selecione a pasta com equipamentos, notas, prioridades, tempos e equipes. O mapa mostra os
          pendentes e você distribui com um clique.
        </p>
        <div className="mt-5 grid gap-2">
          <Button size="lg" onClick={() => abrirPasta(() => inputs.current?.abrirPasta())}>
            <FolderOpen className="h-4 w-4" /> Selecionar pasta
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={usarExemplo}>
              <Sheet className="h-4 w-4" /> Usar exemplo
            </Button>
            <Button variant="outline" asChild>
              <a href="/exemplo/planilhas-exemplo.zip" download>
                <Download className="h-4 w-4" /> Baixar exemplo
              </a>
            </Button>
          </div>
          <button
            className="mt-1 text-xs text-muted-foreground underline-offset-4 hover:underline"
            onClick={() => inputs.current?.abrirArquivos()}
          >
            ou selecione os arquivos .xlsx individualmente
          </button>
        </div>
      </div>
      <InputArquivos ref={inputs} />
    </div>
  );
}
