import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, RotateCcw, Route } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { Configuracao, Equipe, Parada } from "@/lib/domain/types";
import { parseNumero } from "@/lib/excel/normalize";
import {
  aplicarExclusividade,
  equipesSemNota,
  exclusividadeAtiva,
  type ConflitoTerritorio,
} from "@/lib/scheduling/territorio";
import { OBJETIVOS, PERFIS, perfilPorId, programar } from "@/lib/scheduling";
import { FAIXAS_SLA_PADRAO, slaAtivo } from "@/lib/scheduling/sla";
import { criarContexto, type Contexto } from "@/lib/scheduling/contexto";
import { metricasDaRota } from "@/lib/scheduling/metricas";
import { folgaPorSla } from "@/lib/travel/ajustes";
import { dataLocal, matrizCobre, montarViagem, obterMatriz } from "@/lib/travel/cliente";
import { NOMES_PROVEDOR } from "@/lib/travel/tipos";
import { carregarPrevisao } from "@/lib/weather/cliente";
import { previsaoClimaFn } from "@/lib/weather/clima.functions";
import { climaDaPrevisao } from "@/lib/weather/previsao";
import { buscarMatrizServidor, infoViagemFn } from "@/lib/travel/viagem.functions";
import { useContextoMotor, useParadas } from "@/hooks/useRoteiro";
import { avisarCruzamentos, conferirPelasRuas } from "@/hooks/conferirCruzamentos";
import type { ConflitoCruzamento } from "@/lib/scheduling/semCruzamento";
import { useAppStore, type OpcaoRoteirizacao } from "@/store/useAppStore";
import { EquipesEditor } from "./EquipesEditor";

export function AutoRoteirizarDialog({
  aberto,
  onOpenChange,
}: {
  aberto: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const equipes = useAppStore((s) => s.equipes);
  const travadas = useAppStore((s) => s.travadas);
  const rotas = useAppStore((s) => s.rotas);
  const dataset = useAppStore((s) => s.dataset);
  const cfg = useAppStore((s) => s.cfg);
  const setCfg = useAppStore((s) => s.setCfg);
  const aplicarComparacao = useAppStore((s) => s.aplicarComparacao);
  const setCarregando = useAppStore((s) => s.setCarregando);
  const setMatrizViagem = useAppStore((s) => s.setMatrizViagem);
  const paradas = useParadas();
  const ctxExibicao = useContextoMotor();
  const [gerando, setGerando] = useState(false);
  const [resultados, setResultados] = useState<OpcaoRoteirizacao[] | null>(null);
  // Estabilidade: ao reotimizar com um plano já montado, o perfil otimizado evita mudar atribuições.
  const temPlano = Object.values(rotas).some((ids) => ids.length > 0);
  const [manterPlano, setManterPlano] = useState(true);
  const ativas = equipes.filter((e) => e.ativa);
  const nTravadas = Object.values(rotas)
    .flat()
    .filter((id) => travadas[id]).length;
  const perfilId = perfilPorId(cfg.perfilId).id;
  // A comparação vale para as equipes, limites e notas do momento em que foi gerada.
  useEffect(() => setResultados(null), [equipes, paradas, cfg, travadas]);

  const construirEntrada = () => {
    const porId = new Map(paradas.map((p) => [p.id, p]));
    const fixas: Record<string, Parada[]> = {};
    const idsFixos = new Set<string>();
    for (const e of ativas) {
      const lista = (rotas[e.id] ?? [])
        .filter((id) => travadas[id])
        .map((id) => porId.get(id))
        .filter((p): p is Parada => !!p);
      fixas[e.id] = lista;
      lista.forEach((p) => idsFixos.add(p.id));
    }
    for (const [eq, ids] of Object.entries(rotas))
      if (!ativas.some((e) => e.id === eq))
        ids.filter((id) => travadas[id]).forEach((id) => idsFixos.add(id));
    return { fixas, candidatas: paradas.filter((p) => !idsFixos.has(p.id)) };
  };

  const gerar = async (comparar = false) => {
    if (!dataset) return;
    if (!ativas.length) {
      toast.error("Selecione ao menos uma equipe para amanhã");
      return;
    }
    setGerando(true);
    setCarregando(comparar ? "Calculando todos os perfis…" : "Calculando a programação…");
    await new Promise((r) => setTimeout(r, 40));
    try {
      const { fixas, candidatas } = construirEntrada();
      // Tempo de viagem do dia: linha reta, ou matriz do provedor (cache do navegador → servidor).
      const s = useAppStore.getState();
      // Sem escolha na tela, segue o padrão do servidor (TRAVEL_PROVIDER no .env).
      const provedor =
        cfg.provedorViagem ??
        s.provedorPadraoServidor ??
        (await infoViagemFn().catch(() => ({ padrao: "linha_reta" as const }))).padrao;
      let matriz = null;
      if (provedor !== "linha_reta") {
        // Mesmos pontos da matriz do dia (todas as bases + todas as visitas): se ela já foi
        // carregada, é reaproveitada; senão, a nova substitui a do dia sem perder pontos.
        const pontos = [...equipes.map((e) => e.base), ...paradas];
        let md = s.matrizViagem;
        if (!matrizCobre(md, provedor, pontos) || md.aviso) {
          setCarregando(`Calculando distâncias reais · ${NOMES_PROVEDOR[provedor]}…`);
          md = await obterMatriz(pontos, provedor, cfg, buscarMatrizServidor);
          setMatrizViagem(md);
          if (md.aviso) toast.warning("Tempo de viagem", { description: md.aviso });
          setCarregando(comparar ? "Calculando todos os perfis…" : "Calculando a programação…");
        }
        matriz = md.matriz;
      } else setMatrizViagem(null);
      const vd = montarViagem(matriz, cfg, s.ajustesViagem, dataLocal(s.programacao.data));
      const folgaViagem = folgaPorSla(s.ajustesViagem.folgaSla, new Date());
      // Previsão do tempo do dia para as notas com limite climático (cache do servidor).
      const previsao = await carregarPrevisao(paradas, s.programacao.data, s.previsaoClima, (p) =>
        previsaoClimaFn({ data: p }),
      ).catch(() => null);
      if (previsao !== s.previsaoClima) s.setPrevisaoClima(previsao);
      const clima = climaDaPrevisao(previsao);
      const entradaBase = {
        equipes: ativas,
        dist: vd.dist,
        viagem: vd.viagem,
        folgaViagem,
        clima,
        dataPlano: dataLocal(s.programacao.data),
        planoAnterior: temPlano && manterPlano ? s.rotas : undefined,
      };
      const executar = (
        id: string,
      ): OpcaoRoteirizacao & {
        tempoMs: number;
        conflitos: ConflitoCruzamento[];
        avisos: string[];
        conflitosTerritorio: ConflitoTerritorio[];
      } => {
        const r = programar({
          ...entradaBase,
          paradas: candidatas,
          fixas,
          cfg: { ...cfg, perfilId: id },
        });
        return {
          rotas: r.rotas,
          naoAtendidas: r.naoAtendidas,
          criterio: id,
          tempoMs: r.tempoMs,
          conflitos: r.conflitos,
          avisos: r.particao.avisos,
          conflitosTerritorio: r.conflitosTerritorio,
        };
      };
      if (comparar) {
        setResultados(PERFIS.map((p) => executar(p.id)));
        return;
      }
      const a = executar(perfilId);
      const outro = PERFIS.find((p) => p.id !== perfilId)!.id;
      // Modo ruas: confere as polilinhas reais e tenta reparar cruzamentos entre equipes.
      if (provedor !== "linha_reta") setCarregando("Conferindo cruzamentos pelas ruas…");
      const todasPorId = new Map(
        [...paradas, ...Object.values(fixas).flat()].map((p) => [p.id, p]),
      );
      const ruas = await conferirPelasRuas({
        provedor,
        rotas: a.rotas,
        equipes: ativas,
        paradas: todasPorId,
        travadas: new Set(
          Object.values(fixas)
            .flat()
            .map((p) => p.id),
        ),
        ctx: criarContexto({ ...cfg, perfilId }, vd.dist, {
          viagem: vd.viagem,
          folgaViagem,
          clima,
          dataPlano: dataLocal(s.programacao.data),
        }),
        // regera só as duas equipes envolvidas, com a fronteira entre elas deslocada
        reprogramar: (eqs, visitas, fx, ajustePesos) =>
          programar({
            ...entradaBase,
            equipes: eqs,
            paradas: visitas,
            fixas: fx,
            cfg: { ...cfg, perfilId },
            ajustePesos,
          }).rotas,
      });
      if (ruas) a.rotas = { ...a.rotas, ...ruas.rotas };
      // O reparo pelas ruas mexe em rotas: a exclusividade de cidade/bairro é conferida de novo.
      if (exclusividadeAtiva(cfg)) {
        const ex = aplicarExclusividade({
          rotas: a.rotas,
          naoAtendidas: a.naoAtendidas,
          paradas: todasPorId,
          travadas: new Set(
            Object.values(fixas)
              .flat()
              .map((p) => p.id),
          ),
          cfg,
          nomes: new Map(ativas.map((e) => [e.id, e.nome])),
        });
        a.rotas = ex.rotas;
        a.naoAtendidas = ex.naoAtendidas;
      }
      for (const sn of equipesSemNota(a.rotas, ativas, a.naoAtendidas))
        toast.warning("Equipe sem nota", { description: sn.mensagem, duration: 12_000 });
      for (const c of a.conflitosTerritorio)
        toast.warning("Duas equipes travadas na mesma cidade/bairro", {
          description: `${c.nome}: ${c.equipes.map((id) => ativas.find((e) => e.id === id)?.nome ?? id).join(" e ")}. Destrave uma delas para respeitar a regra.`,
          duration: 12_000,
        });
      aplicarComparacao(a, executar(outro));
      avisarCruzamentos({ conflitos: a.conflitos, ruas, avisos: a.avisos });
      toast.info(`Prévia gerada · ${perfilPorId(perfilId).nome}`, {
        description: `${Object.values(a.rotas).flat().length} paradas · ${a.naoAtendidas.length} não atendidas. Confira no mapa e clique em Confirmar (ou Descartar).`,
      });
      onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error("Falha ao roteirizar", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setGerando(false);
      setCarregando(null);
    }
  };

  const usar = (opcao: OpcaoRoteirizacao) => {
    const outra = resultados?.find((r) => r.criterio !== opcao.criterio);
    if (outra) aplicarComparacao(opcao, outra);
    toast.info(`Prévia · ${perfilPorId(opcao.criterio).nome}`, {
      description: "Confira no mapa e clique em Confirmar (ou Descartar).",
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Route className="h-5 w-5 text-primary" /> Roteirizar automaticamente
          </DialogTitle>
          <DialogDescription>
            Defina equipes e limites. O resultado aparece como prévia no mapa e só vale depois de
            Confirmar. Atribuições travadas serão preservadas
            {nTravadas > 0 ? ` (${nTravadas})` : ""}. Restrições duras (habilidade, janela, jornada,
            material, clima, dependência, raio) nunca são violadas: o que não couber fica sem
            atribuição, com o motivo.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6">
          <EquipesEditor />
        </div>
        <section aria-label="Perfil de programação" className="grid gap-2 sm:grid-cols-3">
          {PERFIS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setCfg({ perfilId: p.id });
                setResultados(null);
              }}
              aria-pressed={perfilId === p.id}
              className={`rounded-lg border p-3 text-left transition-colors ${perfilId === p.id ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted"}`}
            >
              <span className="font-semibold">{p.nome}</span>
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                {p.descricao}
              </span>
            </button>
          ))}
        </section>
        {perfilPorId(perfilId).estrategia === "otimizador" && (
          <EditorPesos
            cfg={cfg}
            setCfg={(c) => {
              setCfg(c);
              setResultados(null);
            }}
          />
        )}
        <div className="grid gap-2 rounded-md bg-muted px-3 py-2 sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <Switch
              id="retorno"
              checked={cfg.retornarBase}
              onCheckedChange={(v) => setCfg({ retornarBase: v })}
            />
            <Label htmlFor="retorno" className="text-sm font-normal">
              Contar a volta à base no KM e no tempo
            </Label>
          </div>
          <label
            className="flex items-center gap-2 text-sm"
            title="Parte da jornada que o planejamento deixa livre para urgências que chegarem durante o dia"
          >
            Reservar
            <Input
              type="number"
              min={0}
              max={50}
              step={5}
              className="h-8 w-16 tabular text-sm"
              value={cfg.reservaUrgenciaPct ?? 0}
              onChange={(e) => {
                const n = parseNumero(e.target.value);
                if (n !== null && n >= 0 && n <= 50) {
                  setCfg({ reservaUrgenciaPct: n });
                  setResultados(null);
                }
              }}
            />
            % da jornada para urgências
          </label>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Switch
              id="estrita"
              checked={!!cfg.ordemEstritaPrioridade}
              onCheckedChange={(v) => {
                setCfg({ ordemEstritaPrioridade: v });
                setResultados(null);
              }}
            />
            <Label htmlFor="estrita" className="text-sm font-normal">
              P1 sempre primeiro na rota (ordem estrita por prioridade, sem passar da jornada)
            </Label>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Rotas de equipes diferentes nunca se cruzam: cada equipe atende uma região própria
            (critério de equilíbrio e tolerância em Configurações). Um cruzamento que não puder ser
            desfeito aparece como conflito, marcado no mapa.
          </p>
          {temPlano && (
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch
                id="manter"
                checked={manterPlano}
                onCheckedChange={(v) => {
                  setManterPlano(v);
                  setResultados(null);
                }}
              />
              <Label htmlFor="manter" className="text-sm font-normal">
                Manter o plano atual: ao reotimizar, evitar mudar a equipe das notas já combinadas
                (perfil Otimizado)
              </Label>
            </div>
          )}
        </div>
        {resultados && (
          <div className="grid gap-3 lg:grid-cols-3">
            {resultados.map((r) => (
              <Resultado
                key={r.criterio}
                opcao={r}
                todas={resultados}
                equipes={ativas}
                paradas={paradas}
                ctx={ctxExibicao}
                usar={usar}
              />
            ))}
          </div>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          <span className="self-center text-xs text-muted-foreground">
            {ativas.length} equipe(s) · {dataset?.paradas.length ?? 0} visitas · {cfg.velocidadeKmh}{" "}
            km/h
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => void gerar(true)}
              disabled={gerando || !dataset}
            >
              {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Gerar e comparar os
              perfis
            </Button>
            <Button onClick={() => void gerar(false)} disabled={gerando || !dataset}>
              {gerando ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Route className="h-4 w-4" />
              )}{" "}
              Gerar · {perfilPorId(perfilId).nome.toLowerCase()}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditorPesos({
  cfg,
  setCfg,
}: {
  cfg: Configuracao;
  setCfg: (c: Partial<Configuracao>) => void;
}) {
  const padrao = perfilPorId("otimizado");
  const peso = (codigo: string) =>
    cfg.pesos?.[codigo] ?? padrao.objetivos.find((o) => o.codigo === codigo)?.peso ?? 0;
  return (
    <section aria-label="Pesos dos objetivos" className="rounded-lg border p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-semibold">Pesos dos objetivos</span>
        <Button variant="ghost" size="sm" onClick={() => setCfg({ pesos: {} })}>
          <RotateCcw className="h-3.5 w-3.5" /> Padrão
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {OBJETIVOS.map((o) => (
          <label key={o.codigo} className="block" title={o.descricao}>
            <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
              {o.nome}
            </span>
            <Input
              type="number"
              min={0}
              step={0.5}
              className="h-8 tabular text-sm"
              value={peso(o.codigo)}
              onChange={(e) => {
                const n = parseNumero(e.target.value);
                if (n !== null && n >= 0) setCfg({ pesos: { ...cfg.pesos, [o.codigo]: n } });
              }}
            />
          </label>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Peso 0 desliga o objetivo. "Atender o máximo" deve ficar alto para que nenhuma nota fique de
        fora por economia de km.
      </p>
      <EditorSla cfg={cfg} setCfg={setCfg} />
    </section>
  );
}

/** SLA dinâmico: bônus de prioridade conforme a folga até o prazo (perfil otimizado). */
function EditorSla({
  cfg,
  setCfg,
}: {
  cfg: Configuracao;
  setCfg: (c: Partial<Configuracao>) => void;
}) {
  const faixas = cfg.faixasSla ?? FAIXAS_SLA_PADRAO;
  const rotulo = (d: number) => (d <= 0 ? "Vence até o dia" : `Vence em até ${d} dia(s)`);
  const setBonus = (i: number, bonus: number) =>
    setCfg({ faixasSla: faixas.map((f, k) => (k === i ? { ...f, bonus } : f)) });
  return (
    <div className="mt-3 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <Switch checked={slaAtivo(cfg)} onCheckedChange={(v) => setCfg({ slaDinamico: v })} />
          Prioridade pelo prazo (SLA)
        </label>
        <Button variant="ghost" size="sm" onClick={() => setCfg({ faixasSla: undefined as never })}>
          <RotateCcw className="h-3.5 w-3.5" /> Padrão
        </Button>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Prioridade efetiva = prioridade − bônus. Ex.: P3 que vence amanhã (−1,5) passa à frente de
        P2 com prazo folgado.
      </p>
      {slaAtivo(cfg) && (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {faixas.map((f, i) => (
            <label key={i} className="block">
              <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
                {rotulo(f.ateDias)}
              </span>
              <Input
                type="number"
                min={0}
                max={5}
                step={0.5}
                className="h-8 tabular text-sm"
                value={f.bonus}
                onChange={(e) => {
                  const n = parseNumero(e.target.value);
                  if (n !== null && n >= 0 && n <= 5) setBonus(i, n);
                }}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function Resultado({
  opcao,
  todas,
  equipes,
  paradas,
  ctx,
  usar,
}: {
  opcao: OpcaoRoteirizacao;
  todas: OpcaoRoteirizacao[];
  equipes: Equipe[];
  paradas: Parada[];
  ctx: Contexto;
  usar: (o: OpcaoRoteirizacao) => void;
}) {
  const porId = useMemo(() => new Map(paradas.map((p) => [p.id, p])), [paradas]);
  const resumo = useMemo(() => {
    const de = (o: OpcaoRoteirizacao) => {
      const linhas = equipes.map((e) => {
        const ps = (o.rotas[e.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p);
        return {
          e,
          m: metricasDaRota(e, ps, ctx),
          notas: ps.reduce((n, p) => n + p.notas.length, 0),
          p12: ps.reduce((n, p) => n + p.notas.filter((x) => x.prioridade <= 2).length, 0),
        };
      });
      return {
        linhas,
        atendidas: linhas.reduce((n, x) => n + x.notas, 0),
        km: linhas.reduce((n, x) => n + x.m.kmTotal, 0),
        tempo: linhas.reduce((n, x) => n + x.m.tempoTotalMin, 0),
        p12: linhas.reduce((n, x) => n + x.p12, 0),
        naoAtendidas: o.naoAtendidas.reduce(
          (n, x) => n + (porId.get(x.idEquipamento)?.notas.length ?? 0),
          0,
        ),
      };
    };
    return { este: de(opcao), outras: todas.map(de) };
  }, [opcao, todas, equipes, porId, ctx]);
  const { este, outras } = resumo;
  const melhor = (ok: boolean) =>
    ok ? "rounded bg-emerald-400/20 px-1 text-emerald-700 dark:text-emerald-300" : "";
  return (
    <article className="rounded-xl border p-3">
      <h3 className="font-semibold">{perfilPorId(opcao.criterio).nome}</h3>
      <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
        <div className={melhor(outras.every((o) => este.km <= o.km + 1e-6))}>
          KM total <b>{este.km.toFixed(1)}</b>
        </div>
        <div className={melhor(outras.every((o) => este.tempo <= o.tempo + 1e-6))}>
          Tempo <b>{Math.round(este.tempo)} min</b>
        </div>
        <div className={melhor(outras.every((o) => este.atendidas >= o.atendidas))}>
          Notas atendidas <b>{este.atendidas}</b>
        </div>
        <div className={melhor(outras.every((o) => este.naoAtendidas <= o.naoAtendidas))}>
          Não atendidas <b>{este.naoAtendidas}</b>
        </div>
        <div className={melhor(outras.every((o) => este.p12 >= o.p12))}>
          Prioridade 1 e 2 <b>{este.p12}</b>
        </div>
      </div>
      <ul className="mt-2 space-y-1 border-t pt-2 text-xs">
        {este.linhas.map(({ e, m, notas }) => (
          <li key={e.id} className="flex justify-between gap-2">
            <span className="truncate">
              {e.nome}: {notas} notas
            </span>
            <b className="tabular">{m.kmTotal.toFixed(1)} km</b>
          </li>
        ))}
      </ul>
      <Button className="mt-3 w-full" onClick={() => usar(opcao)}>
        Usar esta opção
      </Button>
    </article>
  );
}
