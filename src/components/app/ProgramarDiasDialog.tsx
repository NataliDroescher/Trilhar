import { useState } from "react";
import { toast } from "sonner";
import { CalendarDays, Loader2 } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { fmtDiaCurto } from "@/lib/domain/format";
import type { NaoAtendida } from "@/lib/domain/types";
import { salvarProgramacao } from "@/lib/persistence/programacoes";
import {
  diasDoHorizonte,
  programarHorizonte,
  type ResultadoHorizonte,
} from "@/lib/scheduling/horizonte";
import { dataLocal, montarViagem } from "@/lib/travel/cliente";
import { locaisComLimite } from "@/lib/weather/cliente";
import { previsaoPeriodoFn } from "@/lib/weather/clima.functions";
import { climaDaPrevisao } from "@/lib/weather/previsao";
import type { PrevisaoDoDia } from "@/lib/weather/tipos";
import { useParadas } from "@/hooks/useRoteiro";
import { useAppStore } from "@/store/useAppStore";

/** A previsão gratuita usada vai até 16 dias. */
const MAX_DIAS = 10;

/**
 * Programação de vários dias: cada dia é programado com as regras normais (sem cruzamento,
 * uma equipe por cidade/bairro, clima do dia); o que não coube passa para o dia seguinte pela
 * prioridade. Ao salvar, cada dia vira uma programação (aberta depois pelo botão Abrir) e o
 * primeiro dia fica na tela.
 */
export function ProgramarDiasDialog({
  aberto,
  onOpenChange,
}: {
  aberto: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const paradas = useParadas();
  const equipes = useAppStore((s) => s.equipes);
  const cfg = useAppStore((s) => s.cfg);
  const inicio = useAppStore((s) => s.programacao.data);
  const [qtd, setQtd] = useState(5);
  const [sabado, setSabado] = useState(false);
  const [domingo, setDomingo] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoHorizonte | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const ativas = equipes.filter((e) => e.ativa);
  const dias = diasDoHorizonte(inicio, Math.min(MAX_DIAS, Math.max(1, qtd)), { sabado, domingo });

  const gerar = async () => {
    if (!ativas.length) {
      toast.error("Selecione ao menos uma equipe");
      return;
    }
    setGerando(true);
    setResultado(null);
    setAviso(null);
    await new Promise((r) => setTimeout(r, 40));
    try {
      const s = useAppStore.getState();
      // Previsão de todos os dias de uma vez, só para as notas com limite climático.
      let previsoes: PrevisaoDoDia[] = [];
      const locais = locaisComLimite(paradas);
      if (locais.length) {
        try {
          previsoes = await previsaoPeriodoFn({
            data: { inicio: dias[0]!, fim: dias[dias.length - 1]!, locais },
          });
        } catch (e) {
          setAviso(
            `Previsão do tempo indisponível (${e instanceof Error ? e.message : String(e)}): as notas com limite climático seguem a configuração "sem previsão".`,
          );
        }
      }
      const porDia = new Map(previsoes.map((p) => [p.dia, p]));
      const matriz = s.matrizViagem?.matriz ?? null;
      const viagens = new Map(
        dias.map((d) => [d, montarViagem(matriz, cfg, s.ajustesViagem, dataLocal(d))]),
      );
      const r = programarHorizonte({
        paradas,
        equipes: ativas,
        cfg,
        dist: viagens.get(dias[0]!)!.dist,
        dias,
        viagemDoDia: (d) => viagens.get(d)?.viagem,
        climaDoDia: (d) => climaDaPrevisao(porDia.get(d) ?? null),
      });
      setResultado(r);
    } catch (e) {
      console.error(e);
      toast.error("Falha ao programar os dias", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setGerando(false);
    }
  };

  const salvar = async () => {
    if (!resultado) return;
    const s = useAppStore.getState();
    const primeiro = resultado.dias[0];
    const titulo = `Semana ${fmtDiaCurto(dias[0]!)}–${fmtDiaCurto(dias[dias.length - 1]!)}`;
    try {
      let idPrimeiro: string | null = null;
      for (const d of resultado.dias) {
        const saiu = new Set(d.equipes.map((e) => e.id));
        const naoAtendidas: NaoAtendida[] = d.naoAtendidas.map((n) => ({
          ...n,
          remarcarPara: resultado.diaDaNota.get(n.idEquipamento) ?? null,
        }));
        const id = await salvarProgramacao({
          id: null,
          nome: `${titulo} · ${fmtDiaCurto(d.dia)}`,
          data: d.dia,
          cfg: s.cfg,
          equipes: s.equipes.map((e) => ({ ...e, ativa: saiu.has(e.id) })),
          rotas: d.rotas,
          travadas: {},
          naoAtendidas,
        });
        if (d === primeiro) idPrimeiro = id;
      }
      if (primeiro && idPrimeiro)
        s.carregarProgramacao({
          programacao: {
            id: idPrimeiro,
            nome: `${titulo} · ${fmtDiaCurto(primeiro.dia)}`,
            data: primeiro.dia,
          },
          cfg: s.cfg,
          equipes: s.equipes,
          rotas: primeiro.rotas,
          travadas: {},
          naoAtendidas: primeiro.naoAtendidas.map((n) => ({
            ...n,
            remarcarPara: resultado.diaDaNota.get(n.idEquipamento) ?? null,
          })),
        });
      toast.success(`${resultado.dias.length} dia(s) salvos`, {
        description: "O primeiro dia está na tela; os outros ficam no botão Abrir.",
      });
      onOpenChange(false);
    } catch (e) {
      toast.error("Falha ao salvar", { description: e instanceof Error ? e.message : String(e) });
    }
  };

  const nome = (id: string) => paradas.find((p) => p.id === id)?.descricao ?? id;

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-primary" /> Programar vários dias
          </DialogTitle>
          <DialogDescription>
            Cada dia segue as regras normais (sem cruzamento, uma equipe por cidade/bairro, clima do
            dia). O que não couber, ou for barrado pelo clima, passa para o próximo dia pela
            prioridade.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-4 text-sm">
          <div className="space-y-1">
            <Label htmlFor="qtd-dias">Dias úteis a partir de {fmtDiaCurto(inicio)}</Label>
            <Input
              id="qtd-dias"
              type="number"
              min={1}
              max={MAX_DIAS}
              value={qtd}
              onChange={(e) => setQtd(Number(e.target.value) || 1)}
              className="h-8 w-24"
            />
          </div>
          <label className="flex items-center gap-2">
            <Switch checked={sabado} onCheckedChange={setSabado} /> Sábado
          </label>
          <label className="flex items-center gap-2">
            <Switch checked={domingo} onCheckedChange={setDomingo} /> Domingo
          </label>
          <span className="text-xs text-muted-foreground">{dias.map(fmtDiaCurto).join(", ")}</span>
        </div>

        {aviso && <p className="text-xs text-signal">{aviso}</p>}

        {resultado && (
          <div className="min-h-0 flex-1 space-y-3 overflow-auto text-sm">
            <table className="w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1">Dia</th>
                  <th>Equipes</th>
                  <th>Paradas</th>
                  <th>Ficaram para depois</th>
                </tr>
              </thead>
              <tbody className="tabular">
                {resultado.dias.map((d) => (
                  <tr key={d.dia} className="border-t">
                    <td className="py-1">{fmtDiaCurto(d.dia)}</td>
                    <td>{Object.values(d.rotas).filter((ids) => ids.length).length}</td>
                    <td>{Object.values(d.rotas).flat().length}</td>
                    <td>{d.naoAtendidas.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {resultado.remarcadas.length > 0 && (
              <div>
                <div className="mb-1 font-semibold">Remarcadas pelo clima</div>
                <ul className="space-y-0.5 text-xs">
                  {resultado.remarcadas.map((m) => (
                    <li key={m.visitaId}>
                      {nome(m.visitaId)}: {fmtDiaCurto(m.de)} →{" "}
                      {m.para ? fmtDiaCurto(m.para) : "sem dia bom no período"}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {resultado.diaDaNota.size} notas programadas · {resultado.naoAtendidas.length} sem dia
              no período
            </p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={gerar} disabled={gerando || !paradas.length}>
            {gerando && <Loader2 className="h-4 w-4 animate-spin" />} Gerar
          </Button>
          <Button onClick={salvar} disabled={!resultado}>
            Salvar os dias
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
