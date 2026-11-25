import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Route } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { Configuracao, Equipe, Parada } from "@/lib/domain/types";
import type { Dataset } from "@/lib/excel/buildDataset";
import { provedorLinhaReta, type DistanciaFn } from "@/lib/routing/distance";
import { roteirizar } from "@/lib/routing/autoAssign";
import { calcularMetricas } from "@/lib/routing/metrics";
import { useAppStore, type CriterioRoteirizacao, type OpcaoRoteirizacao } from "@/store/useAppStore";
import { EquipesEditor } from "./EquipesEditor";

const nomeCriterio = (c: CriterioRoteirizacao) => c === "prioridade" ? "Por prioridade" : "Por menor roteiro";

export function AutoRoteirizarDialog({ aberto, onOpenChange }: { aberto: boolean; onOpenChange: (v: boolean) => void }) {
  const equipes = useAppStore((s) => s.equipes);
  const travadas = useAppStore((s) => s.travadas);
  const rotas = useAppStore((s) => s.rotas);
  const dataset = useAppStore((s) => s.dataset);
  const cfg = useAppStore((s) => s.cfg);
  const setCfg = useAppStore((s) => s.setCfg);
  const aplicarComparacao = useAppStore((s) => s.aplicarComparacao);
  const setCarregando = useAppStore((s) => s.setCarregando);
  const [gerando, setGerando] = useState(false);
  const [criterio, setCriterio] = useState<CriterioRoteirizacao>("prioridade");
  const [resultados, setResultados] = useState<Record<CriterioRoteirizacao, OpcaoRoteirizacao> | null>(null);
  const ativas = equipes.filter((e) => e.ativa);
  const nTravadas = Object.values(rotas).flat().filter((id) => travadas[id]).length;

  const construirEntrada = () => {
    const porId = new Map(dataset!.paradas.map((p) => [p.id, p]));
    const fixas: Record<string, Parada[]> = {};
    const idsFixos = new Set<string>();
    for (const e of ativas) {
      const lista = (rotas[e.id] ?? []).filter((id) => travadas[id]).map((id) => porId.get(id)).filter((p): p is Parada => !!p);
      fixas[e.id] = lista;
      lista.forEach((p) => idsFixos.add(p.id));
    }
    for (const [eq, ids] of Object.entries(rotas)) if (!ativas.some((e) => e.id === eq)) ids.filter((id) => travadas[id]).forEach((id) => idsFixos.add(id));
    return { fixas, candidatas: dataset!.paradas.filter((p) => !idsFixos.has(p.id)) };
  };

  const gerar = async (comparar = false) => {
    if (!dataset) return;
    if (!ativas.length) { toast.error("Selecione ao menos uma equipe para amanhã"); return; }
    setGerando(true);
    setCarregando("Calculando opções de roteirização…");
    await new Promise((r) => setTimeout(r, 40));
    try {
      const t0 = performance.now();
      const { fixas, candidatas } = construirEntrada();
      const dist = provedorLinhaReta(cfg.fatorCorrecao).distanciaKm;
      const executar = (c: CriterioRoteirizacao): OpcaoRoteirizacao => {
        const r = roteirizar({ paradas: candidatas, equipes: ativas, fixas, cfg, dist, criterio: c });
        return { ...r, criterio: c };
      };
      const a = executar(criterio);
      const b = comparar ? executar(criterio === "prioridade" ? "menor_roteiro" : "prioridade") : a;
      if (comparar) { setResultados({ prioridade: a, menor_roteiro: b }); return; }
      aplicarComparacao(a, b);
      toast.success(`Roteiro gerado · ${nomeCriterio(criterio)}`, { description: `${Object.values(a.rotas).flat().length} paradas · ${a.naoAtendidas.length} não atendidas · ${Math.round(performance.now() - t0)} ms` });
      onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error("Falha ao roteirizar", { description: e instanceof Error ? e.message : String(e) });
    } finally { setGerando(false); setCarregando(null); }
  };

  const usar = (opcao: OpcaoRoteirizacao) => {
    const outra = resultados?.[opcao.criterio === "prioridade" ? "menor_roteiro" : "prioridade"];
    if (outra) aplicarComparacao(opcao, outra);
    onOpenChange(false);
  };

  return <Dialog open={aberto} onOpenChange={onOpenChange}>
    <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col">
      <DialogHeader><DialogTitle className="flex items-center gap-2"><Route className="h-5 w-5 text-primary" /> Roteirizar automaticamente</DialogTitle>
        <DialogDescription>Defina equipes e limites. Atribuições travadas serão preservadas{nTravadas > 0 ? ` (${nTravadas})` : ""}.</DialogDescription></DialogHeader>
      <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6"><EquipesEditor /></div>
      <section aria-label="Critério de roteirização" className="grid gap-2 sm:grid-cols-2">
        {(["prioridade", "menor_roteiro"] as const).map((c) => <button key={c} type="button" onClick={() => { setCriterio(c); setResultados(null); }} aria-pressed={criterio === c} className={`rounded-lg border p-3 text-left transition-colors ${criterio === c ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted"}`}>
          <span className="font-semibold">{nomeCriterio(c)}</span><span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{c === "prioridade" ? "Prioridades altas entram primeiro; datas mais antigas desempatarão. Limites de KM, serviços e jornada são respeitados." : "Agrupa por proximidade e reduz o trajeto com vizinho mais próximo e 2-opt; prioridade desempata a distribuição."}</span>
        </button>)}
      </section>
      <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2"><Switch id="retorno" checked={cfg.retornarBase} onCheckedChange={(v) => setCfg({ retornarBase: v })} /><Label htmlFor="retorno" className="text-sm font-normal">Contar a volta à base no KM e no tempo</Label></div>
      {resultados && <div className="grid gap-3 sm:grid-cols-2">{(["prioridade", "menor_roteiro"] as const).map((c) => <Resultado key={c} opcao={resultados[c]} equipes={ativas} dataset={dataset!} cfg={cfg} dist={provedorLinhaReta(cfg.fatorCorrecao).distanciaKm} outra={resultados[c === "prioridade" ? "menor_roteiro" : "prioridade"]} usar={usar} />)}</div>}
      <DialogFooter className="gap-2 sm:justify-between">
        <span className="self-center text-xs text-muted-foreground">{ativas.length} equipe(s) · {dataset?.paradas.length ?? 0} equipamentos · {cfg.velocidadeKmh} km/h</span>
        <div className="flex gap-2"><Button variant="outline" onClick={() => void gerar(true)} disabled={gerando || !dataset}>{gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Gerar e comparar as duas opções</Button><Button onClick={() => void gerar(false)} disabled={gerando || !dataset}>{gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Route className="h-4 w-4" />} Gerar {nomeCriterio(criterio).toLowerCase()}</Button></div>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function Resultado({ opcao, equipes, dataset, cfg, dist, outra, usar }: { opcao: OpcaoRoteirizacao; equipes: Equipe[]; dataset: Dataset; cfg: Configuracao; dist: DistanciaFn; outra: OpcaoRoteirizacao; usar: (o: OpcaoRoteirizacao) => void }) {
  const porId = useMemo(() => new Map(dataset.paradas.map((p) => [p.id, p])), [dataset]);
  const stats = useMemo(() => {
    const linhas = equipes.map((e) => {
      const ps = (opcao.rotas[e.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p);
      return { e, m: calcularMetricas(e, ps, cfg, dist), notas: ps.reduce((n, p) => n + p.notas.length, 0) };
    });
    const atendidas = linhas.reduce((n, x) => n + x.notas, 0);
    const ids = new Set(Object.values(opcao.rotas).flat());
    const paradas = dataset.paradas.filter((p) => ids.has(p.id));
    return { linhas, atendidas, km: linhas.reduce((n, x) => n + x.m.kmTotal, 0), tempo: linhas.reduce((n, x) => n + x.m.tempoTotalMin, 0), p12: paradas.reduce((n, p) => n + p.notas.filter((x) => x.prioridade <= 2).length, 0), alertas: linhas.reduce((n, x) => n + Number(x.m.violacoes.km || x.m.violacoes.servicos || x.m.violacoes.jornada), 0) };
  }, [equipes, opcao, porId, cfg, dist, dataset]);
  const idsOutra = new Set(Object.values(outra.rotas).flat());
  const notasNao = dataset.paradas.reduce((n, p) => n + p.notas.length, 0) - stats.atendidas;
  const outrasParadas = dataset.paradas.filter((p) => idsOutra.has(p.id));
  const outrasNotas = outrasParadas.reduce((n, p) => n + p.notas.length, 0);
  const outroKm = equipes.reduce((n, e) => n + calcularMetricas(e, (outra.rotas[e.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p), cfg, dist).kmTotal, 0);
  const outroTempo = equipes.reduce((n, e) => n + calcularMetricas(e, (outra.rotas[e.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p), cfg, dist).tempoTotalMin, 0);
  const outroP12 = outrasParadas.reduce((n, p) => n + p.notas.filter((x) => x.prioridade <= 2).length, 0);
  const outrasNao = dataset.paradas.reduce((n, p) => n + p.notas.length, 0) - outrasNotas;
  const melhorClasse = (melhor: boolean) => melhor ? "rounded bg-emerald-400/20 px-1 text-emerald-700 dark:text-emerald-300" : "";
  return <article className="rounded-xl border p-3"><h3 className="font-semibold">{nomeCriterio(opcao.criterio)}</h3>
    <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs"><div className={melhorClasse(stats.km <= outroKm)}>KM total <b>{stats.km.toFixed(1)}</b></div><div className={melhorClasse(stats.tempo <= outroTempo)}>Tempo estimado <b>{Math.round(stats.tempo)} min</b></div><div className={melhorClasse(stats.atendidas >= outrasNotas)}>Notas atendidas <b>{stats.atendidas}</b></div><div className={melhorClasse(notasNao <= outrasNao)}>Não atendidas <b>{notasNao}</b></div><div className={melhorClasse(stats.p12 >= outroP12)}>Prioridade 1 e 2 <b>{stats.p12}</b></div><div>Alertas <b>{stats.alertas}</b></div></div>
    <ul className="mt-2 space-y-1 border-t pt-2 text-xs">{stats.linhas.map(({ e, m, notas }) => { const outraEquipe = calcularMetricas(e, (outra.rotas[e.id] ?? []).map((id) => porId.get(id)).filter((p): p is Parada => !!p), cfg, dist); return <li key={e.id} className="flex justify-between"><span>{e.nome}: {notas} notas · <b className={melhorClasse(m.kmTotal <= outraEquipe.kmTotal)}>{m.kmTotal.toFixed(1)} km</b></span><span>{m.violacoes.km ? "Limite de KM" : m.violacoes.servicos ? "Limite de serviços" : m.violacoes.jornada ? "Jornada" : "Dentro dos limites"}</span></li>; })}</ul>
    <Button className="mt-3 w-full" onClick={() => usar(opcao)}>Usar esta opção</Button>
  </article>;
}
