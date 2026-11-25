import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Route } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { Parada } from "@/lib/domain/types";
import { provedorLinhaReta } from "@/lib/routing/distance";
import { roteirizar } from "@/lib/routing/autoAssign";
import { useAppStore } from "@/store/useAppStore";
import { EquipesEditor } from "./EquipesEditor";

export function AutoRoteirizarDialog({ aberto, onOpenChange }: { aberto: boolean; onOpenChange: (v: boolean) => void }) {
  const equipes = useAppStore((s) => s.equipes);
  const travadas = useAppStore((s) => s.travadas);
  const rotas = useAppStore((s) => s.rotas);
  const dataset = useAppStore((s) => s.dataset);
  const cfg = useAppStore((s) => s.cfg);
  const setCfg = useAppStore((s) => s.setCfg);
  const aplicar = useAppStore((s) => s.aplicarRoteirizacao);
  const setCarregando = useAppStore((s) => s.setCarregando);
  const [gerando, setGerando] = useState(false);
  const ativas = equipes.filter((e) => e.ativa);
  const nTravadas = Object.values(rotas).flat().filter((id) => travadas[id]).length;

  const gerar = async () => {
    if (!dataset) return;
    if (!ativas.length) {
      toast.error("Selecione ao menos uma equipe para amanhã");
      return;
    }
    setGerando(true);
    setCarregando("Roteirizando…");
    await new Promise((r) => setTimeout(r, 40));
    try {
      const porId = new Map(dataset.paradas.map((p) => [p.id, p]));
      const fixas: Record<string, Parada[]> = {};
      const idsFixos = new Set<string>();
      for (const e of ativas) {
        const lista = (rotas[e.id] ?? []).filter((id) => travadas[id]).map((id) => porId.get(id)).filter((p): p is Parada => !!p);
        fixas[e.id] = lista;
        lista.forEach((p) => idsFixos.add(p.id));
      }
      // travadas em equipes inativas continuam fora da distribuição
      for (const [eq, ids] of Object.entries(rotas)) if (!ativas.some((e) => e.id === eq)) ids.filter((id) => travadas[id]).forEach((id) => idsFixos.add(id));
      const candidatas = dataset.paradas.filter((p) => !idsFixos.has(p.id));
      const t0 = performance.now();
      const r = roteirizar({ paradas: candidatas, equipes: ativas, fixas, cfg, dist: provedorLinhaReta(cfg.fatorCorrecao).distanciaKm });
      aplicar(r.rotas, r.naoAtendidas);
      const atendidas = Object.values(r.rotas).flat().length;
      toast.success(`Roteiro gerado para ${ativas.length} equipe(s)`, {
        description: `${atendidas} paradas atribuídas · ${r.naoAtendidas.length} não atendidas · ${Math.round(performance.now() - t0)} ms`,
      });
      onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error("Falha ao roteirizar", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setGerando(false);
      setCarregando(null);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Route className="h-5 w-5 text-primary" /> Roteirizar automaticamente
          </DialogTitle>
          <DialogDescription>
            Marque as equipes que trabalham amanhã e ajuste os limites. Prioridade mais alta entra primeiro; equipes recebem as notas mais próximas.
            {nTravadas > 0 && ` ${nTravadas} atribuição(ões) travada(s) serão mantidas.`}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6">
          <EquipesEditor />
        </div>
        <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2">
          <Switch id="retorno" checked={cfg.retornarBase} onCheckedChange={(v) => setCfg({ retornarBase: v })} />
          <Label htmlFor="retorno" className="text-sm font-normal">Contar a volta à base no KM e no tempo</Label>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <span className="self-center text-xs text-muted-foreground">
            {ativas.length} equipe(s) · {dataset?.paradas.length ?? 0} equipamentos · fator {cfg.fatorCorrecao.toLocaleString("pt-BR")} · {cfg.velocidadeKmh} km/h
          </span>
          <Button onClick={gerar} disabled={gerando || !dataset}>
            {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Route className="h-4 w-4" />} Gerar roteiro
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
