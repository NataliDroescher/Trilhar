import { createPortal } from "react-dom";
import { fmtDataIso, fmtDuracao, fmtKm, minParaHoraSafe } from "@/lib/domain/format";
import { useRoteiros } from "@/hooks/useRoteiro";
import { useAppStore } from "@/store/useAppStore";

/** Folha de roteiro de uma equipe, visível apenas na impressão. */
export function ImpressaoRoteiro() {
  const id = useAppStore((s) => s.impressao);
  const programacao = useAppStore((s) => s.programacao);
  const roteiros = useRoteiros();
  const r = roteiros.find((x) => x.equipe.id === id);
  if (!r || typeof document === "undefined") return null;
  const m = r.metricas;
  return createPortal(
    <div className="area-impressao p-2 font-sans text-[11px]">
      <div className="mb-3 flex items-end justify-between border-b-2 border-foreground pb-2">
        <div>
          <div className="font-display text-xl font-bold">Roteiro · {r.equipe.nome}</div>
          <div>
            Atendimento em {fmtDataIso(programacao.data)}
            {programacao.nome ? ` · ${programacao.nome}` : ""}
          </div>
        </div>
        <div className="text-right">
          <div>
            {r.paradas.length} paradas · {m.servicos} serviços
          </div>
          <div>
            {fmtKm(m.kmTotal)} · {fmtDuracao(m.tempoTotalMin)} · {minParaHoraSafe(m.inicioMin)}–
            {minParaHoraSafe(m.fimMin)}
          </div>
          {m.preparoMin > 0 && <div>inclui {fmtDuracao(m.preparoMin)} para montar as cenas</div>}
        </div>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b text-left">
            <th className="py-1 pr-2">#</th>
            <th className="pr-2">Chegada</th>
            <th className="pr-2">Equipamento / endereço</th>
            <th className="pr-2">Notas</th>
            <th className="pr-2 text-right">Tempo</th>
            <th className="text-right">Trecho</th>
          </tr>
        </thead>
        <tbody>
          {r.paradas.map((p, i) => (
            <tr key={p.id} className="break-inside-avoid border-b align-top">
              <td className="py-1.5 pr-2 font-bold">{i + 1}</td>
              <td className="tabular pr-2">{minParaHoraSafe(m.trechos[i]?.chegadaMin ?? 0)}</td>
              <td className="pr-2">
                <b>{p.id}</b> {p.descricao}
                <div>{p.endereco}</div>
              </td>
              <td className="pr-2">
                {p.notas.map((n) => (
                  <div key={n.id}>
                    {n.id} · {n.tipoServico} · P{n.prioridade}
                  </div>
                ))}
              </td>
              <td className="tabular pr-2 text-right">{fmtDuracao(p.tempoMin)}</td>
              <td className="tabular text-right">{fmtKm(m.trechos[i]?.distanciaKm ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 grid grid-cols-2 gap-8 pt-6">
        <div className="border-t pt-1">Responsável da equipe</div>
        <div className="border-t pt-1">Programador</div>
      </div>
    </div>,
    document.body,
  );
}
