import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Circle, ExternalLink, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  conectarOsrmFn,
  iniciarOsrmFn,
  pararOsrmFn,
  removerChaveOrsFn,
  salvarChaveOrsFn,
  statusConfigViagemFn,
  statusOsrmFn,
} from "@/lib/travel/configuracao.functions";
import type { ProvedorViagemId } from "@/lib/travel/tipos";
import { cn } from "@/lib/utils";

type StatusConfig = Awaited<ReturnType<typeof statusConfigViagemFn>>;
type StatusAssistente = Awaited<ReturnType<typeof statusOsrmFn>>;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Configuração guiada do provedor escolhido. `aoConcluir` recebe o provedor pronto para uso. */
export function ConfigurarProvedor({
  id,
  aoConcluir,
}: {
  id: Exclude<ProvedorViagemId, "linha_reta">;
  aoConcluir: (id: ProvedorViagemId) => void;
}) {
  const [status, setStatus] = useState<StatusConfig | null>(null);
  const atualizar = async (): Promise<void> => {
    try {
      setStatus(await statusConfigViagemFn());
    } catch (e) {
      toast.error("Não foi possível ler a configuração", { description: msg(e) });
    }
  };
  useEffect(() => void atualizar(), []);
  if (!status)
    return (
      <div className="flex items-center gap-2 rounded-lg border border-dashed p-3 text-xs">
        <Loader2 className="h-4 w-4 animate-spin" /> Verificando configuração…
      </div>
    );
  if (!status.podeConfigurar)
    return (
      <div className="rounded-lg border border-dashed p-3 text-xs">
        A configuração pela tela só funciona acessando o app pela própria máquina
        (http://localhost). Em servidor, defina as variáveis de ambiente.
      </div>
    );
  return id === "ors" ? (
    <ConfigOrs status={status} atualizar={atualizar} aoConcluir={() => aoConcluir("ors")} />
  ) : (
    <ConfigOsrm status={status} atualizar={atualizar} aoConcluir={() => aoConcluir("osrm")} />
  );
}

function Passo({
  ok,
  titulo,
  children,
}: {
  ok: boolean | null;
  titulo: string;
  children?: React.ReactNode;
}) {
  const Icone = ok === null ? Circle : ok ? CheckCircle2 : XCircle;
  return (
    <li className="flex gap-2">
      <Icone
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          ok ? "text-emerald-600" : ok === false ? "text-destructive" : "text-muted-foreground",
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{titulo}</div>
        {children && <div className="mt-1 text-muted-foreground">{children}</div>}
      </div>
    </li>
  );
}

function ConfigOrs({
  status,
  atualizar,
  aoConcluir,
}: {
  status: StatusConfig;
  atualizar: () => Promise<void>;
  aoConcluir: () => void;
}) {
  const [chave, setChave] = useState("");
  const [testando, setTestando] = useState(false);
  const salvar = async () => {
    setTestando(true);
    try {
      const r = await salvarChaveOrsFn({ data: { chave } });
      toast.success("OpenRouteService configurado", {
        description: `Teste real: ${r.minutos.toFixed(1)} min entre dois pontos de Porto Alegre.`,
      });
      setChave("");
      await atualizar();
      aoConcluir();
    } catch (e) {
      toast.error("A chave não funcionou", { description: msg(e) });
    } finally {
      setTestando(false);
    }
  };
  return (
    <div className="rounded-lg border p-3 text-xs">
      <p className="mb-2 text-sm font-semibold">Configurar OpenRouteService (gratuito)</p>
      <ol className="space-y-3">
        <Passo
          ok={status.ors.configurado ? true : null}
          titulo="1. Criar a conta e a chave gratuita"
        >
          Entre em{" "}
          <a
            href="https://account.heigit.org/signup"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-primary underline"
          >
            account.heigit.org <ExternalLink className="h-3 w-3" />
          </a>
          , crie a conta (plano Standard, gratuito), confirme o e-mail e copie a chave em "API
          Keys". Este passo precisa ser feito por você.
        </Passo>
        <Passo ok={status.ors.configurado} titulo="2. Colar a chave aqui">
          {status.ors.configurado && (
            <p className="mb-1">Chave atual: {status.ors.chave}. Cole outra para trocar.</p>
          )}
          <div className="flex gap-2">
            <Input
              value={chave}
              onChange={(e) => setChave(e.target.value)}
              placeholder="Cole a chave do OpenRouteService"
              className="h-8 font-mono text-xs"
              type="password"
              autoComplete="off"
            />
            <Button
              type="button"
              size="sm"
              onClick={() => void salvar()}
              disabled={testando || !chave.trim()}
            >
              {testando && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Testar e salvar
            </Button>
          </div>
          <p className="mt-1">
            O app faz uma consulta real para validar e grava a chave no arquivo .env do projeto
            (nunca no navegador).
          </p>
        </Passo>
      </ol>
      {status.ors.configurado && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-2"
          onClick={() =>
            void removerChaveOrsFn()
              .then(atualizar)
              .then(() => toast.success("Chave removida"))
          }
        >
          Remover chave
        </Button>
      )}
    </div>
  );
}

function ConfigOsrm({
  status,
  atualizar,
  aoConcluir,
}: {
  status: StatusConfig;
  atualizar: () => Promise<void>;
  aoConcluir: () => void;
}) {
  const req = status.osrm.requisitos;
  const [assistente, setAssistente] = useState<StatusAssistente>(status.osrm.assistente);
  const [regiao, setRegiao] = useState<"porto_alegre" | "sul">("porto_alegre");
  const [url, setUrl] = useState(status.osrm.url ?? "");
  const [conectando, setConectando] = useState(false);
  const rodando = !["parado", "pronto", "erro"].includes(assistente.etapa);
  const ramMin = regiao === "sul" ? 8 : 4;
  const discoMin = regiao === "sul" ? 8 : 2;

  // Acompanha o progresso do preparo.
  useEffect(() => {
    if (!rodando) return;
    const t = setInterval(() => {
      void statusOsrmFn().then((s) => {
        setAssistente(s);
        if (s.etapa === "pronto") {
          toast.success("OSRM local pronto");
          void atualizar().then(aoConcluir);
        }
      });
    }, 1500);
    return () => clearInterval(t);
  }, [rodando, atualizar, aoConcluir]);

  const iniciar = async () => {
    try {
      setAssistente(await iniciarOsrmFn({ data: { regiao } }));
    } catch (e) {
      toast.error("Não foi possível iniciar", { description: msg(e) });
      await atualizar();
    }
  };
  const conectar = async () => {
    setConectando(true);
    try {
      await conectarOsrmFn({ data: { url } });
      toast.success("OSRM conectado");
      await atualizar();
      aoConcluir();
    } catch (e) {
      toast.error("Não foi possível conectar", { description: msg(e) });
    } finally {
      setConectando(false);
    }
  };

  const etapas: [string, string][] = [
    ["download", "Baixar mapa"],
    ["extract", "Extrair vias"],
    ["partition", "Particionar"],
    ["customize", "Otimizar"],
    ["subir", "Subir servidor"],
    ["verificar", "Testar"],
  ];
  const idxAtual = etapas.findIndex(([e]) => e === assistente.etapa);

  return (
    <div className="space-y-3 rounded-lg border p-3 text-xs">
      <p className="text-sm font-semibold">Configurar OSRM</p>
      <div>
        <p className="font-medium">
          Opção A — conectar a um OSRM que já existe (ex.: servidor da empresa)
        </p>
        <div className="mt-1 flex gap-2">
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://servidor:5000"
            className="h-8 text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void conectar()}
            disabled={conectando || !url.trim()}
          >
            {conectando && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Testar e usar
          </Button>
        </div>
        {status.osrm.url && (
          <p className="mt-1">
            Configurado: {status.osrm.url} ·{" "}
            {status.osrm.responde ? "respondendo" : "não responde agora"}
          </p>
        )}
      </div>

      <div>
        <p className="font-medium">Opção B — instalar e rodar o OSRM nesta máquina (automático)</p>
        <ol className="mt-2 space-y-2">
          <Passo ok={req.dockerInstalado} titulo="Docker Desktop instalado">
            {!req.dockerInstalado && (
              <>
                Instale o{" "}
                <a
                  href="https://www.docker.com/products/docker-desktop/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-primary underline"
                >
                  Docker Desktop <ExternalLink className="h-3 w-3" />
                </a>{" "}
                (requer permissão de administrador, WSL2 e reinício do Windows). Depois clique em
                "Verificar de novo".
              </>
            )}
          </Passo>
          <Passo
            ok={req.dockerInstalado ? req.dockerRodando : null}
            titulo="Docker Desktop aberto e rodando"
          >
            {req.dockerInstalado &&
              !req.dockerRodando &&
              "Abra o Docker Desktop e espere ficar verde."}
          </Passo>
          <Passo
            ok={req.ramGb >= ramMin}
            titulo={`Memória: ${req.ramGb.toLocaleString("pt-BR")} GB (recomendado ${ramMin} GB ou mais)`}
          >
            {req.ramGb < ramMin &&
              "Com pouca memória, o preparo do mapa e o próprio Docker podem travar ou falhar."}
          </Passo>
          <Passo
            ok={req.discoLivreGb === null ? null : req.discoLivreGb >= discoMin}
            titulo={`Disco livre: ${req.discoLivreGb?.toLocaleString("pt-BR") ?? "?"} GB (necessário ~${discoMin} GB)`}
          />
          <Passo
            ok={req.servidorLocalResponde || assistente.etapa === "pronto" ? true : null}
            titulo="Preparar o mapa e subir o servidor"
          >
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={regiao}
                onChange={(e) => setRegiao(e.target.value as typeof regiao)}
                className="h-8 rounded-md border bg-background px-2"
                disabled={rodando}
              >
                <option value="porto_alegre">Porto Alegre e região (~25 MB, mais leve)</option>
                <option value="sul">Região Sul do Brasil (~430 MB)</option>
              </select>
              <Button
                type="button"
                size="sm"
                onClick={() => void iniciar()}
                disabled={rodando || !req.dockerInstalado || !req.dockerRodando}
              >
                {rodando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {req.dadosPreparados === regiao ? "Subir servidor" : "Preparar e subir"}
              </Button>
              {req.servidorLocalResponde && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void pararOsrmFn().then(atualizar)}
                >
                  Parar servidor local
                </Button>
              )}
            </div>
            {assistente.etapa !== "parado" && (
              <div className="mt-2 space-y-1">
                <div className="flex flex-wrap gap-1">
                  {etapas.map(([e, nome], i) => (
                    <span
                      key={e}
                      className={cn(
                        "rounded px-1.5 py-0.5",
                        assistente.etapa === "pronto" || i < idxAtual
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : i === idxAtual
                            ? "bg-primary/15 text-primary"
                            : "bg-muted",
                      )}
                    >
                      {nome}
                      {e === "download" &&
                        assistente.etapa === "download" &&
                        assistente.progresso != null &&
                        ` ${Math.round(assistente.progresso * 100)}%`}
                    </span>
                  ))}
                </div>
                {assistente.erro && <p className="text-destructive">{assistente.erro}</p>}
                <pre className="max-h-32 overflow-auto rounded bg-muted p-2 text-[10.5px] leading-snug">
                  {assistente.log.slice(-12).join("\n")}
                </pre>
              </div>
            )}
          </Passo>
        </ol>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1"
          onClick={() => void atualizar()}
        >
          Verificar de novo
        </Button>
      </div>
      <p className="text-muted-foreground">
        Sem Docker, use o OpenRouteService gratuito (só precisa da chave) ou a linha reta.
      </p>
    </div>
  );
}
