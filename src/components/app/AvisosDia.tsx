import { useMemo } from "react";
import { CloudRain, Construction, MapPinned, RefreshCw, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useContextoMotor, useParadasPorId } from "@/hooks/useRoteiro";
import type { Parada } from "@/lib/domain/types";
import { replanejarDia } from "@/lib/scheduling/replanejamento";
import { dataLocal } from "@/lib/travel/cliente";
import { LIMIARES_CHUVA_PADRAO, type NivelAvisoClima } from "@/lib/weather/regras";
import { avaliarAvisosClima } from "@/lib/weather/risco";
import { useAppStore } from "@/store/useAppStore";

const ROTULO: Record<NivelAvisoClima, string> = {
  alerta: "Alerta de chuva intensa",
  atencao: "Atenção: chuva forte",
  chance_chuva: "Despachada com chance de chuva",
};

const hojeIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Avisos do dia no painel de roteiros: clima (chance de chuva e chuva intensa), equipes sem
 * nota pela exclusividade de cidade/bairro, interdições lidas do mapa e o botão de replanejar
 * durante o dia (mantém o que já foi feito e refaz o resto com as vias e o clima atuais).
 */
export function AvisosDia() {
  const rotas = useAppStore((s) => s.rotas);
  const equipes = useAppStore((s) => s.equipes);
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const cfg = useAppStore((s) => s.cfg);
  const data = useAppStore((s) => s.programacao.data);
  const info = useAppStore((s) => s.infoMapaBloqueios);
  const bloqueios = useAppStore((s) => s.ajustesViagem.bloqueios);
  const desvios = useAppStore((s) => s.ajustesViagem.desviosReais);
  const porId = useParadasPorId();
  const ctx = useContextoMotor();

  const comRota = useMemo(
    () => equipes.filter((e) => (rotas[e.id]?.length ?? 0) > 0),
    [equipes, rotas],
  );
  const avisos = useMemo(
    () => avaliarAvisosClima(rotas, porId, comRota, ctx, cfg.alertaChuva ?? LIMIARES_CHUVA_PADRAO),
    [rotas, porId, comRota, ctx, cfg.alertaChuva],
  );
  const programado = comRota.length > 0;
  const semNota = programado ? equipes.filter((e) => e.ativa && !(rotas[e.id]?.length ?? 0)) : [];
  const porExclusividade = naoAtendidas.filter(
    (n) => n.motivo === "Cidade/bairro de outra equipe",
  ).length;
  const manuais = bloqueios.filter((b) => b.ativo && b.origem !== "automatico").length;
  const automaticos = bloqueios.filter((b) => b.ativo && b.origem === "automatico").length;
  const reais = desvios ? Object.keys(desvios.trechos).length : 0;
  const ehHoje = data === hojeIso();
  const nome = (id?: string) => equipes.find((e) => e.id === id)?.nome ?? id ?? "";

  const replanejar = () => {
    const agora = new Date();
    const agoraMin = agora.getHours() * 60 + agora.getMinutes();
    const pendentes = naoAtendidas
      .map((n) => porId.get(n.idEquipamento))
      .filter((p): p is Parada => !!p);
    const r = replanejarDia({
      rotas,
      paradas: porId,
      equipes: comRota,
      agoraMin,
      pendentes,
      cfg,
      dist: ctx.dist,
      viagem: ctx.viagem,
      clima: ctx.clima,
      dataPlano: dataLocal(data),
    });
    useAppStore.getState().aplicarRoteirizacao(r.rotas, r.naoAtendidas);
    const feitas = Object.values(r.feitas).flat().length;
    toast.success("Programação refeita a partir de agora", {
      description: `${feitas} visita(s) já feitas mantidas · ${r.movidas.length} mudaram de equipe ou saíram · ${r.naoAtendidas.length} sem atender`,
    });
    for (const s of r.programacao.equipesSemNota)
      toast.warning("Equipe sem nota", { description: s.mensagem });
  };

  if (!programado && !automaticos && !manuais && !info?.aviso) return null;

  return (
    <div className="space-y-2 border-b px-4 py-3 text-xs">
      {avisos.length > 0 && (
        <div>
          <div className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-400">
            <CloudRain className="h-4 w-4" /> {avisos.length} aviso(s) de chuva
          </div>
          <ul className="mt-1 space-y-0.5">
            {avisos.map((a) => (
              <li key={`${a.visitaId}-${a.nivel}`}>
                <b className="tabular">{a.visitaId}</b> · {nome(a.equipeId)} —{" "}
                <span className={a.nivel === "alerta" ? "font-semibold text-destructive" : ""}>
                  {ROTULO[a.nivel]}
                </span>
                : {a.mensagem}
              </li>
            ))}
          </ul>
        </div>
      )}
      {semNota.length > 0 && (
        <div className="flex items-start gap-2 text-destructive">
          <UserX className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {semNota.map((e) => e.nome).join(", ")} sem nenhuma nota
            {porExclusividade
              ? `: as cidades/bairros próximos já estão com outras equipes (${porExclusividade} nota(s) sem atender pela exclusividade).`
              : "."}
          </span>
        </div>
      )}
      {programado && porExclusividade > 0 && !semNota.length && (
        <div className="flex items-start gap-2 text-muted-foreground">
          <MapPinned className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {porExclusividade} nota(s) sem atender: a cidade/bairro já está com outra equipe hoje.
          </span>
        </div>
      )}
      {(automaticos > 0 || manuais > 0 || info?.aviso) && (
        <div className="flex items-start gap-2 text-muted-foreground">
          <Construction className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {automaticos} interdição(ões) do mapa do RS
            {info?.obtidoEm
              ? ` (lido às ${new Date(info.obtidoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })})`
              : ""}
            {manuais ? ` · ${manuais} cadastrada(s) à mão` : ""}
            {reais ? ` · ${reais} trecho(s) com desvio real calculado` : ""}
            {info?.aviso ? ` · ${info.aviso}` : ""}
          </span>
        </div>
      )}
      {programado && ehHoje && (
        <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={replanejar}>
          <RefreshCw className="h-3.5 w-3.5" /> Replanejar a partir de agora
        </Button>
      )}
    </div>
  );
}
