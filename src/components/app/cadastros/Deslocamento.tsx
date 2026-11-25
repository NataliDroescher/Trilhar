import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { BloqueioViagem, MultiplicadorHorario, ZonaRisco } from "@/lib/travel/ajustes";
import { limparCacheNavegador } from "@/lib/travel/cliente";
import { NOMES_PROVEDOR, type ProvedorViagemId } from "@/lib/travel/tipos";
import { infoViagemFn } from "@/lib/travel/viagem.functions";
import { amanhaIso } from "@/lib/domain/format";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";
import { AreaCampo } from "./AreaCampo";
import { ConfigurarProvedor } from "./ConfigProvedores";
import { Campo, CampoHora, CampoNumero, CampoTexto, novoId } from "./campos";

type Info = Awaited<ReturnType<typeof infoViagemFn>>;
const DIAS = ["D", "S", "T", "Q", "Q", "S", "S"];

export function Deslocamento() {
  return (
    <div className="space-y-5">
      <Provedor />
      <FolgaSla />
      <Multiplicadores />
      <Bloqueios />
      <Zonas />
      <p className="text-[11px] text-muted-foreground">
        Mapas e distâncias reais: © OpenStreetMap contributors. Sem trânsito em tempo real nesta
        fase: use os multiplicadores e bloqueios para refletir a realidade local.
      </p>
    </div>
  );
}

function Secao({
  titulo,
  descricao,
  acao,
  children,
}: {
  titulo: string;
  descricao: string;
  acao?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{titulo}</h3>
          <p className="text-xs text-muted-foreground">{descricao}</p>
        </div>
        {acao}
      </div>
      {children}
    </section>
  );
}

function Provedor() {
  const cfg = useAppStore((s) => s.cfg);
  const setCfg = useAppStore((s) => s.setCfg);
  const setMatriz = useAppStore((s) => s.setMatrizViagem);
  const [info, setInfo] = useState<Info | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ajuda, setAjuda] = useState<ProvedorViagemId | null>(null);
  const [verificando, setVerificando] = useState(false);
  const verificar = () => {
    setVerificando(true);
    infoViagemFn()
      .then((i) => {
        setInfo(i);
        setErro(null);
      })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)))
      .finally(() => setVerificando(false));
  };
  useEffect(verificar, []);
  const padraoServidor = useAppStore((s) => s.provedorPadraoServidor);
  const atual: ProvedorViagemId =
    cfg.provedorViagem ?? padraoServidor ?? info?.padrao ?? "linha_reta";
  return (
    <Secao
      titulo="Tempo de viagem"
      descricao="Fonte das distâncias e tempos entre os pontos. As consultas ficam em cache (no servidor e no navegador)."
    >
      {erro && (
        <p className="text-xs text-destructive">Não foi possível consultar o servidor: {erro}</p>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        {(
          info?.provedores ?? [
            {
              id: "linha_reta" as const,
              nome: NOMES_PROVEDOR.linha_reta,
              configurado: true,
              detalhe: "",
            },
          ]
        ).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              // Provedor não configurado: mostra como configurar em vez de selecionar.
              if (!p.configurado) return setAjuda(p.id);
              setAjuda(null);
              setCfg({ provedorViagem: p.id });
              setMatriz(null);
            }}
            aria-pressed={atual === p.id}
            className={cn(
              "rounded-lg border p-2.5 text-left text-xs transition-colors",
              atual === p.id ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted",
              !p.configurado && "border-dashed opacity-70",
            )}
          >
            <span className="block text-sm font-semibold">{p.nome}</span>
            <span className="text-muted-foreground">{p.detalhe}</span>
            {p.id === "ors" && info?.cotaOrsRestante != null && (
              <span className="mt-1 block">Cota restante hoje: {info.cotaOrsRestante}</span>
            )}
          </button>
        ))}
      </div>
      {ajuda && ajuda !== "linha_reta" && (
        <ConfigurarProvedor
          id={ajuda}
          aoConcluir={(id) => {
            setCfg({ provedorViagem: id });
            setMatriz(null);
            setAjuda(null);
            verificar();
          }}
        />
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          limparCacheNavegador();
          setMatriz(null);
          toast.success("Cache de distâncias do navegador limpo");
        }}
      >
        Limpar cache do navegador
      </Button>
    </Secao>
  );
}

function FolgaSla() {
  const folga = useAppStore((s) => s.ajustesViagem.folgaSla);
  const set = useAppStore((s) => s.setAjustesViagem);
  return (
    <Secao
      titulo="Folga para SLA apertado"
      descricao="Minutos extras de deslocamento para notas cujo prazo vence logo, reduzindo o risco de atraso."
    >
      <div className="grid max-w-md grid-cols-2 gap-3">
        <CampoNumero
          rotulo="Prazo vence em até"
          sufixo="h"
          valor={folga.horasAntesDoPrazo}
          onChange={(v) => set({ folgaSla: { ...folga, horasAntesDoPrazo: v ?? 24 } })}
        />
        <CampoNumero
          rotulo="Folga"
          sufixo="min"
          step={5}
          valor={folga.folgaMin}
          onChange={(v) => set({ folgaSla: { ...folga, folgaMin: v ?? 0 } })}
        />
      </div>
    </Secao>
  );
}

function useLista<K extends "multiplicadores" | "bloqueios" | "zonasRisco">(lista: K) {
  const itens = useAppStore((s) => s.ajustesViagem[lista]);
  const set = useAppStore((s) => s.setAjustesViagem);
  type Item = (typeof itens)[number];
  return {
    itens,
    adicionar: (item: Item) => set({ [lista]: [...itens, item] } as never),
    atualizar: (id: string, patch: Partial<Item>) =>
      set({ [lista]: itens.map((x) => (x.id === id ? { ...x, ...patch } : x)) } as never),
    remover: (id: string) => set({ [lista]: itens.filter((x) => x.id !== id) } as never),
  };
}

function Cartao({
  ativo,
  onAtivo,
  onRemover,
  children,
}: {
  ativo: boolean;
  onAtivo: (v: boolean) => void;
  onRemover: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid gap-3 rounded-lg border p-3 sm:grid-cols-4", !ativo && "opacity-60")}>
      {children}
      <div className="flex items-center justify-between sm:col-span-4">
        <label className="flex items-center gap-2 text-xs">
          <Switch checked={ativo} onCheckedChange={onAtivo} /> Ativo
        </label>
        <Button type="button" variant="ghost" size="sm" onClick={onRemover}>
          <Trash2 className="h-3.5 w-3.5" /> Remover
        </Button>
      </div>
    </div>
  );
}

function Multiplicadores() {
  const { itens, adicionar, atualizar, remover } = useLista("multiplicadores");
  const novo = (): MultiplicadorHorario => ({
    id: novoId(),
    nome: "Horário de pico",
    ativo: true,
    area: null,
    diasSemana: [1, 2, 3, 4, 5],
    inicio: "17:00",
    fim: "19:00",
    fator: 1.3,
  });
  return (
    <Secao
      titulo="Multiplicadores de horário"
      descricao="Ex.: das 17h às 19h, dias úteis, no centro: tempo × 1,3. Vale o maior multiplicador que se aplicar ao trajeto."
      acao={
        <Button type="button" size="sm" variant="outline" onClick={() => adicionar(novo())}>
          <Plus className="h-3.5 w-3.5" /> Adicionar
        </Button>
      }
    >
      {itens.map((m) => (
        <Cartao
          key={m.id}
          ativo={m.ativo}
          onAtivo={(ativo) => atualizar(m.id, { ativo })}
          onRemover={() => remover(m.id)}
        >
          <CampoTexto
            className="sm:col-span-2"
            rotulo="Nome"
            valor={m.nome}
            onCommit={(nome) => atualizar(m.id, { nome })}
          />
          <CampoNumero
            rotulo="Fator"
            step={0.05}
            valor={m.fator}
            onChange={(v) => v && atualizar(m.id, { fator: v })}
            dica="1,3 = 30% mais lento"
          />
          <Campo rotulo="Dias">
            <div className="flex gap-0.5 pt-1">
              {DIAS.map((d, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={m.diasSemana.includes(i)}
                  onClick={() =>
                    atualizar(m.id, {
                      diasSemana: m.diasSemana.includes(i)
                        ? m.diasSemana.filter((x) => x !== i)
                        : [...m.diasSemana, i].sort(),
                    })
                  }
                  className={cn(
                    "h-6 w-6 rounded text-[11px] font-semibold",
                    m.diasSemana.includes(i)
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {d}
                </button>
              ))}
            </div>
          </Campo>
          <CampoHora
            rotulo="De"
            valor={m.inicio}
            onChange={(v) => v && atualizar(m.id, { inicio: v })}
          />
          <CampoHora
            rotulo="Até"
            valor={m.fim}
            onChange={(v) => v && atualizar(m.id, { fim: v })}
          />
          <div className="sm:col-span-2">
            <AreaCampo
              area={m.area}
              permitirTodas
              alvo={{ lista: "multiplicadores", id: m.id }}
              onLimpar={() => atualizar(m.id, { area: null })}
            />
          </div>
        </Cartao>
      ))}
    </Secao>
  );
}

function Bloqueios() {
  const { itens, adicionar, atualizar, remover } = useLista("bloqueios");
  const dia = useAppStore((s) => s.programacao.data) || amanhaIso();
  const novo = (): BloqueioViagem => ({
    id: novoId(),
    descricao: "Via interditada",
    ativo: true,
    tipo: "bloqueio",
    area: { tipo: "circulo", centro: { lat: 0, lng: 0 }, raioKm: 0 },
    inicio: `${dia}T00:00`,
    fim: `${dia}T23:59`,
    desvioMin: 15,
    fator: 1.5,
  });
  return (
    <Secao
      titulo="Bloqueios e lentidões"
      descricao="Bloqueio: destino dentro da área fica inacessível no período; trajeto que só atravessa soma o desvio. Lentidão: multiplica o tempo de quem atravessa."
      acao={
        <Button type="button" size="sm" variant="outline" onClick={() => adicionar(novo())}>
          <Plus className="h-3.5 w-3.5" /> Adicionar
        </Button>
      }
    >
      {itens.map((b) => (
        <Cartao
          key={b.id}
          ativo={b.ativo}
          onAtivo={(ativo) => atualizar(b.id, { ativo })}
          onRemover={() => remover(b.id)}
        >
          <CampoTexto
            className="sm:col-span-2"
            rotulo="Descrição"
            valor={b.descricao}
            onCommit={(descricao) => atualizar(b.id, { descricao })}
          />
          <Campo rotulo="Tipo">
            <select
              value={b.tipo}
              onChange={(e) => atualizar(b.id, { tipo: e.target.value as BloqueioViagem["tipo"] })}
              className="h-8 w-full rounded-md border bg-background px-2 text-sm"
            >
              <option value="bloqueio">Bloqueio</option>
              <option value="lentidao">Lentidão</option>
            </select>
          </Campo>
          {b.tipo === "bloqueio" ? (
            <CampoNumero
              rotulo="Desvio"
              sufixo="min"
              step={5}
              valor={b.desvioMin}
              onChange={(v) => atualizar(b.id, { desvioMin: v ?? 0 })}
            />
          ) : (
            <CampoNumero
              rotulo="Fator"
              step={0.1}
              valor={b.fator}
              onChange={(v) => v && atualizar(b.id, { fator: v })}
            />
          )}
          <Campo rotulo="Início" className="sm:col-span-2">
            <Input
              type="datetime-local"
              value={b.inicio}
              onChange={(e) => e.target.value && atualizar(b.id, { inicio: e.target.value })}
              className="h-8 text-sm"
            />
          </Campo>
          <Campo rotulo="Fim" className="sm:col-span-2">
            <Input
              type="datetime-local"
              value={b.fim}
              onChange={(e) => e.target.value && atualizar(b.id, { fim: e.target.value })}
              className="h-8 text-sm"
            />
          </Campo>
          <div className="sm:col-span-4">
            <AreaCampo
              area={b.area.tipo === "circulo" && b.area.raioKm === 0 ? null : b.area}
              alvo={{ lista: "bloqueios", id: b.id }}
            />
          </div>
        </Cartao>
      ))}
    </Secao>
  );
}

function Zonas() {
  const { itens, adicionar, atualizar, remover } = useLista("zonasRisco");
  const novo = (): ZonaRisco => ({
    id: novoId(),
    nome: "Zona de risco",
    ativo: true,
    area: { tipo: "circulo", centro: { lat: 0, lng: 0 }, raioKm: 0 },
    penalidadeMin: 10,
  });
  return (
    <Secao
      titulo="Zonas de risco"
      descricao="Somam minutos a trajetos que entram ou atravessam a zona (ex.: acesso controlado, escolta)."
      acao={
        <Button type="button" size="sm" variant="outline" onClick={() => adicionar(novo())}>
          <Plus className="h-3.5 w-3.5" /> Adicionar
        </Button>
      }
    >
      {itens.map((z) => (
        <Cartao
          key={z.id}
          ativo={z.ativo}
          onAtivo={(ativo) => atualizar(z.id, { ativo })}
          onRemover={() => remover(z.id)}
        >
          <CampoTexto
            className="sm:col-span-2"
            rotulo="Nome"
            valor={z.nome}
            onCommit={(nome) => atualizar(z.id, { nome })}
          />
          <CampoNumero
            rotulo="Penalidade"
            sufixo="min"
            step={5}
            valor={z.penalidadeMin}
            onChange={(v) => atualizar(z.id, { penalidadeMin: v ?? 0 })}
          />
          <div />
          <CampoHora
            rotulo="Vale de (opcional)"
            valor={z.inicio}
            onChange={(inicio) => atualizar(z.id, { inicio })}
          />
          <CampoHora rotulo="Até" valor={z.fim} onChange={(fim) => atualizar(z.id, { fim })} />
          <div className="sm:col-span-2">
            <AreaCampo
              area={z.area.tipo === "circulo" && z.area.raioKm === 0 ? null : z.area}
              alvo={{ lista: "zonasRisco", id: z.id }}
            />
          </div>
        </Cartao>
      ))}
    </Secao>
  );
}
