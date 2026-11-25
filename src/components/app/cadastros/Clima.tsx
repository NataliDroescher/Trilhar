import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useParadas } from "@/hooks/useRoteiro";
import { fmtDataIso } from "@/lib/domain/format";
import { locaisComLimite } from "@/lib/weather/cliente";
import {
  infoClimaFn,
  listarEvidenciasClimaFn,
  previsaoClimaFn,
  registrarClimaExecucaoFn,
} from "@/lib/weather/clima.functions";
import { piorCaso } from "@/lib/weather/previsao";
import type { EvidenciaClima } from "@/lib/weather/tipos";
import { useAppStore } from "@/store/useAppStore";

type Info = Awaited<ReturnType<typeof infoClimaFn>>;

/** Clima: provedor, política sem previsão, previsão do dia e evidências na execução. */
export function Clima() {
  const cfg = useAppStore((s) => s.cfg);
  const setCfg = useAppStore((s) => s.setCfg);
  const previsao = useAppStore((s) => s.previsaoClima);
  const dia = useAppStore((s) => s.programacao.data);
  const dataset = useAppStore((s) => s.dataset);
  const paradas = useParadas();
  const [info, setInfo] = useState<Info | null>(null);
  const [evidencias, setEvidencias] = useState<EvidenciaClima[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => {
    infoClimaFn()
      .then(setInfo)
      .catch(() => setInfo(null));
    listarEvidenciasClimaFn()
      .then(setEvidencias)
      .catch(() => setEvidencias([]));
  }, []);

  const sensiveis = useMemo(() => paradas.filter((p) => p.requisitos?.clima), [paradas]);
  const executadas = useMemo(
    () =>
      (dataset?.executadas ?? []).filter((n) => n.lat != null && n.lng != null && n.dataExecucao),
    [dataset],
  );
  const celulas = previsao ? Object.values(previsao.celulas) : [];
  const resumo = celulas.length ? piorCaso(celulas.flat()) : null;

  const atualizar = async () => {
    setOcupado("previsao");
    try {
      const p = await previsaoClimaFn({ data: { dia, locais: locaisComLimite(paradas) } });
      useAppStore.getState().setPrevisaoClima(p);
      toast.success("Previsão atualizada", {
        description: p.aviso ?? `${Object.keys(p.celulas).length} área(s) consultada(s)`,
      });
    } catch (e) {
      toast.error("Não foi possível obter a previsão", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setOcupado(null);
    }
  };

  const registrarExecutadas = async () => {
    setOcupado("evidencias");
    let ok = 0;
    let falhas = 0;
    for (const n of executadas) {
      const d = n.dataExecucao!;
      const instante = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      try {
        await registrarClimaExecucaoFn({
          data: { notaId: n.id, local: { lat: n.lat!, lng: n.lng! }, instante },
        });
        ok++;
      } catch {
        falhas++;
      }
    }
    setEvidencias(await listarEvidenciasClimaFn());
    setOcupado(null);
    toast[falhas ? "warning" : "success"]("Evidências de clima", {
      description: `${ok} registrada(s)${falhas ? ` · ${falhas} sem dados (datas muito antigas ou futuras)` : ""}`,
    });
  };

  return (
    <div className="space-y-5 text-sm">
      <section className="space-y-1">
        <h3 className="font-semibold">Provedor de previsão</h3>
        <p className="text-xs text-muted-foreground">
          {info?.nome ?? "—"} · previsão hora a hora por área (~11 km), com cache no servidor
          {info?.cotaRestante != null &&
            ` · cota restante hoje: ${info.cotaRestante.toLocaleString("pt-BR")}`}
        </p>
        {info && !info.comercial && (
          <p className="flex gap-1.5 rounded-md border border-warning/50 bg-warning/10 p-2 text-xs">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />O Open-Meteo gratuito é só
            para uso não comercial (~10.000 chamadas/dia). Antes de cobrar clientes, contrate o
            plano comercial (OPEN_METEO_API_KEY) ou hospede uma instância própria (OPEN_METEO_URL).
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="font-semibold">Previsão do dia {fmtDataIso(dia)}</h3>
        {!sensiveis.length ? (
          <p className="text-xs text-muted-foreground">
            Nenhuma nota com limite climático. Defina limites (chuva, vento, tempestade,
            temperatura) em Cadastros → Tipos de serviço.
          </p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {sensiveis.length} visita(s) com limite climático · {celulas.length} área(s) com
              previsão
              {resumo &&
                ` · pior caso do dia: chuva ${resumo.chuvaMmH} mm/h, vento ${resumo.ventoKmh} km/h, rajada ${resumo.rajadaKmh} km/h${resumo.tempestade ? ", tempestade prevista" : ""}, ${resumo.tempMinC}–${resumo.tempMaxC} °C`}
            </p>
            {previsao?.aviso && <p className="text-xs text-destructive">{previsao.aviso}</p>}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void atualizar()}
              disabled={!!ocupado}
            >
              {ocupado === "previsao" && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Atualizar
              previsão
            </Button>
          </>
        )}
        <label className="flex items-center gap-2 text-xs">
          <Switch
            checked={cfg.climaSemPrevisao === "bloquear"}
            onCheckedChange={(v) => setCfg({ climaSemPrevisao: v ? "bloquear" : "permitir" })}
          />
          Sem previsão disponível, não agendar notas com limite climático
        </label>
        <p className="text-xs text-muted-foreground">
          O motor só agenda uma nota com limite climático em horário cuja previsão respeite o
          limite, esperando a melhora dentro do dia quando possível. Notas já agendadas que entrarem
          em risco aparecem no topo de "Roteiros por equipe", com proposta de reagendamento.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className="font-semibold">Evidência do clima na execução</h3>
        <p className="text-xs text-muted-foreground">
          Guarda no servidor o clima no local e no dia (ou horário, quando informado pelo app da
          equipe) em que cada nota foi executada. Com só a data, registra o pior caso do dia. Dados
          de até ~3 meses atrás.
        </p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void registrarExecutadas()}
          disabled={!!ocupado || !executadas.length}
        >
          {ocupado === "evidencias" && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Registrar
          clima das {executadas.length} nota(s) executada(s)
        </Button>
        {evidencias.length > 0 && (
          <div className="max-h-48 overflow-auto rounded-md border">
            <table className="w-full text-xs">
              <thead className="bg-muted text-left">
                <tr>
                  <th className="px-2 py-1">Nota</th>
                  <th className="px-2 py-1">Quando</th>
                  <th className="px-2 py-1">Chuva</th>
                  <th className="px-2 py-1">Vento/rajada</th>
                  <th className="px-2 py-1">Tempestade</th>
                  <th className="px-2 py-1">Temp.</th>
                </tr>
              </thead>
              <tbody>
                {evidencias
                  .slice(-50)
                  .reverse()
                  .map((e) => (
                    <tr key={e.notaId} className="border-t">
                      <td className="px-2 py-1 tabular">{e.notaId}</td>
                      <td className="px-2 py-1 tabular">
                        {e.instante.replace("T", " ")}
                        {e.tipo === "dia" ? " (dia)" : ""}
                      </td>
                      <td className="px-2 py-1 tabular">{e.condicao.chuvaMmH} mm/h</td>
                      <td className="px-2 py-1 tabular">
                        {e.condicao.ventoKmh}/{e.condicao.rajadaKmh} km/h
                      </td>
                      <td className="px-2 py-1">{e.condicao.tempestade ? "sim" : "não"}</td>
                      <td className="px-2 py-1 tabular">
                        {e.condicao.tempMinC}–{e.condicao.tempMaxC} °C
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="text-[11px] text-muted-foreground">
        Dados de tempo: Open-Meteo.com (CC BY 4.0).
      </p>
    </div>
  );
}
