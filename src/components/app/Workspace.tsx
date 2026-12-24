import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import {
  Download,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  PanelBottomOpen,
  PanelLeftOpen,
  PanelRightOpen,
  Sheet,
} from "lucide-react";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";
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
import { useHistoricoRoteiro } from "@/hooks/useDespacho";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";
import { Cabecalho } from "./Cabecalho";
import { Marca } from "./Marca";
import { PainelRoteiros } from "./PainelRoteiros";
import { DiagnosticoDialog } from "./DiagnosticoDialog";
import { ImpressaoRoteiro } from "./ImpressaoRoteiro";
import { CadastrosDialog } from "./cadastros/CadastrosDialog";
import { ArrastarNotas } from "./despacho/ArrastarNotas";
import { BarraAvisos } from "./despacho/BarraAvisos";
import { Cronograma } from "./despacho/Cronograma";
import { MenuLateral } from "./despacho/MenuLateral";
import { PainelDetalhes } from "./despacho/PainelDetalhes";
import { PainelEsquerdo } from "./despacho/PainelEsquerdo";
import { InputArquivos, type InputArquivosHandle } from "./InputArquivos";

const MapaNotas = lazy(() => import("./MapaNotas"));

export function Workspace() {
  const dataset = useAppStore((s) => s.dataset);
  const carregando = useAppStore((s) => s.carregando);
  const celular = useIsMobile();

  useEffect(() => {
    void useAppStore.persist.rehydrate();
  }, []);
  useMatrizAutomatica();
  useClimaDoDia();
  useRemarcacaoClima();
  useTerritorio();
  useViasFechadas();
  useHistoricoRoteiro();

  const mapa = (
    <div className="relative isolate z-0 h-full min-h-0">
      <Suspense fallback={<div className="h-full w-full animate-pulse bg-muted" />}>
        <MapaNotas />
      </Suspense>
    </div>
  );

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-dvh flex-col overflow-hidden bg-background">
        <Cabecalho />
        <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
          <MenuLateral />
          <ArrastarNotas>
            {celular ? <TelaCelular mapa={mapa} /> : <TelaDespacho mapa={mapa} />}
          </ArrastarNotas>
          {!dataset && !carregando && <BoasVindas />}
          {carregando && (
            <div className="absolute inset-0 z-[600] grid place-items-center bg-background/60 backdrop-blur-[2px]">
              <div className="flex items-center gap-3 rounded-xl border bg-card px-5 py-4 shadow-float">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span className="text-sm font-medium">{carregando}</span>
              </div>
            </div>
          )}
        </div>
        <DiagnosticoDialog />
        <ImpressaoRoteiro />
        <CadastrosDialog />
      </div>
    </TooltipProvider>
  );
}

/** Computador: notas à esquerda, mapa e cronograma no centro, detalhes à direita. */
function TelaDespacho({ mapa }: { mapa: ReactNode }) {
  const dataset = useAppStore((s) => s.dataset);
  const visao = useAppStore((s) => s.visao);
  const paineis = useAppStore((s) => s.paineis);
  const setPainel = useAppStore((s) => s.setPainel);
  const comCronograma = !!dataset && paineis.cronograma;
  const colunas = useDefaultLayout({
    id: "trilhar:despacho-colunas",
    panelIds: [
      ...(paineis.notas ? ["notas"] : []),
      "centro",
      ...(dataset && paineis.detalhes ? ["detalhes"] : []),
    ],
    storage: localStorage,
  });
  const linhas = useDefaultLayout({
    id: "trilhar:despacho-linhas",
    panelIds: ["mapa", ...(comCronograma ? ["cronograma"] : [])],
    storage: localStorage,
  });

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {!paineis.notas && (
        <AbaRecolhida
          lado="esquerda"
          rotulo="Notas e regiões"
          onClick={() => setPainel("notas", true)}
        />
      )}
      <Group
        orientation="horizontal"
        className="min-w-0 flex-1"
        defaultLayout={colunas.defaultLayout}
        onLayoutChanged={colunas.onLayoutChanged}
      >
        {paineis.notas && (
          <>
            <Panel id="notas" defaultSize="320px" minSize="270px" maxSize="480px">
              <aside aria-label="Notas e regiões" className="relative h-full bg-card">
                {dataset ? (
                  <PainelEsquerdo recolher={() => setPainel("notas", false)} />
                ) : (
                  <PainelVazio />
                )}
              </aside>
            </Panel>
            <Divisor rotulo="Largura do painel da esquerda" />
          </>
        )}
        <Panel id="centro" minSize="340px">
          <main className="flex h-full min-h-0 flex-col">
            {dataset && <BarraAvisos />}
            <div className="relative min-h-0 flex-1">
              {/* O mapa fica montado nas outras visões: guarda a posição e confere os cruzamentos. */}
              <div className={cn("h-full", visao !== "mapa" && "invisible absolute inset-0")}>
                <Group
                  orientation="vertical"
                  defaultLayout={linhas.defaultLayout}
                  onLayoutChanged={linhas.onLayoutChanged}
                >
                  <Panel id="mapa" minSize="180px">
                    {mapa}
                  </Panel>
                  {comCronograma && (
                    <>
                      <Divisor horizontal rotulo="Altura da programação" />
                      <Panel id="cronograma" defaultSize="38%" minSize="110px">
                        {visao === "mapa" && <Cronograma podeRecolher />}
                      </Panel>
                    </>
                  )}
                </Group>
              </div>
              {visao === "cronograma" && (
                <div className="absolute inset-0">
                  <Cronograma />
                </div>
              )}
              {visao === "grade" && (
                <div className="absolute inset-0 bg-background">
                  <PainelRoteiros grade />
                </div>
              )}
            </div>
            {dataset && visao === "mapa" && !paineis.cronograma && (
              <button
                className="flex h-9 shrink-0 items-center gap-2 border-t bg-card px-3 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => setPainel("cronograma", true)}
              >
                <PanelBottomOpen className="h-4 w-4" /> Programação por equipe
              </button>
            )}
          </main>
        </Panel>
        {dataset && paineis.detalhes && (
          <>
            <Divisor rotulo="Largura dos detalhes" />
            <Panel id="detalhes" defaultSize="310px" minSize="270px" maxSize="520px">
              <PainelDetalhes />
            </Panel>
          </>
        )}
      </Group>
      {dataset && !paineis.detalhes && (
        <AbaRecolhida
          lado="direita"
          rotulo="Detalhes"
          onClick={() => setPainel("detalhes", true)}
        />
      )}
    </div>
  );
}

function Divisor({ horizontal, rotulo }: { horizontal?: boolean; rotulo: string }) {
  return (
    <Separator
      aria-label={rotulo}
      className={cn(
        "group relative z-10 grid shrink-0 place-items-center bg-border transition-colors hover:bg-primary focus-visible:bg-primary focus-visible:outline-none data-[separator=active]:bg-primary",
        horizontal ? "h-1.5 w-full" : "w-1.5",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "rounded-full bg-muted-foreground/60",
          horizontal ? "h-0.5 w-8" : "h-8 w-0.5",
        )}
      />
    </Separator>
  );
}

function AbaRecolhida({
  lado,
  rotulo,
  onClick,
}: {
  lado: "esquerda" | "direita";
  rotulo: string;
  onClick: () => void;
}) {
  const Icone = lado === "esquerda" ? PanelLeftOpen : PanelRightOpen;
  return (
    <button
      onClick={onClick}
      aria-label={`Abrir ${rotulo.toLowerCase()}`}
      className={cn(
        "flex w-9 shrink-0 flex-col items-center gap-2 bg-card py-3 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        lado === "esquerda" ? "border-r" : "border-l",
      )}
    >
      <Icone className="h-4 w-4" />
      <span className="[writing-mode:vertical-rl]">{rotulo}</span>
    </button>
  );
}

/** Celular: mapa em cima e as listas em abas embaixo. */
function TelaCelular({ mapa }: { mapa: ReactNode }) {
  const dataset = useAppStore((s) => s.dataset);
  const aba = useAppStore((s) => s.abaLateral);
  const setAba = useAppStore((s) => s.setAbaLateral);
  const nRoteirizadas = useAppStore((s) => Object.values(s.rotas).flat().length);
  return (
    <div className="flex min-h-0 flex-1 flex-col-reverse">
      <aside className="flex h-[45vh] w-full shrink-0 flex-col border-t bg-card">
        {dataset ? (
          <Tabs
            value={aba}
            onValueChange={(v) => setAba(v as typeof aba)}
            className="flex min-h-0 flex-1 flex-col gap-0"
          >
            <div className="border-b px-4 py-3">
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
            </div>
            <TabsContent value="notas" className="mt-0 min-h-0 flex-1 data-[state=inactive]:hidden">
              <PainelEsquerdo />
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
      <main className="relative min-h-0 flex-1">{mapa}</main>
    </div>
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
