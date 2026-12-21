import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { normalizeKey } from "@/lib/excel/normalize";
import {
  REQUISITOS_VAZIOS,
  type LimitesClimaticos,
  type RequisitosServico,
} from "@/lib/scheduling/modelo";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";
import { CampoNumero, CampoTexto, mapaParaTexto, textoParaMapa } from "./campos";

/** Requisitos por tipo de serviço: habilidades, materiais, limites climáticos e equipes simultâneas. */
export function TiposServico() {
  const dataset = useAppStore((s) => s.dataset);
  const requisitosTipo = useAppStore((s) => s.requisitosTipo);
  const [aberto, setAberto] = useState<string | null>(null);

  // Requisitos vindos da planilha (tempos.xlsx), por tipo.
  const daPlanilha = useMemo(() => {
    const m = new Map<string, RequisitosServico | undefined>();
    for (const p of dataset?.paradas ?? [])
      for (const n of p.notas)
        if (!m.has(normalizeKey(n.tipoServico)) || n.requisitos)
          m.set(normalizeKey(n.tipoServico), n.requisitos);
    return m;
  }, [dataset]);

  const tipos = dataset?.tiposServico ?? [];
  if (!tipos.length)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Carregue as planilhas para ver os tipos de serviço.
      </p>
    );
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        O que for definido aqui substitui as colunas opcionais de tempos.xlsx. Notas sem requisitos
        podem ser atendidas por qualquer equipe.
      </p>
      {tipos.map((tipo) => {
        const chave = normalizeKey(tipo);
        const editado = requisitosTipo[chave];
        const req = editado ?? daPlanilha.get(chave);
        return (
          <div key={chave} className="rounded-lg border">
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
              onClick={() => setAberto(aberto === chave ? null : chave)}
              aria-expanded={aberto === chave}
            >
              <span className="font-semibold">{tipo}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {resumo(req)}
              </span>
              {editado && (
                <span className="rounded bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">
                  editado
                </span>
              )}
              <ChevronDown
                className={cn("h-4 w-4 transition-transform", aberto === chave && "rotate-180")}
              />
            </button>
            {aberto === chave && <EditorTipo chave={chave} req={req} editado={!!editado} />}
          </div>
        );
      })}
    </div>
  );
}

function resumo(r: RequisitosServico | undefined): string {
  if (!r) return "sem requisitos";
  const c = r.clima;
  return (
    [
      r.habilidades.map((h) => `${h.codigo}≥${h.nivel}`).join(", "),
      r.materiais.length
        ? `materiais: ${r.materiais.map((m) => `${m.quantidade}× ${m.codigo}`).join(", ")}`
        : "",
      c
        ? `clima: ${[c.chuvaMmHMax !== undefined && `chuva≤${c.chuvaMmHMax}`, c.probChuvaMaxPct !== undefined && `chance de chuva≤${c.probChuvaMaxPct}%`, c.ventoKmhMax !== undefined && `vento≤${c.ventoKmhMax}`, c.semTempestade && "sem tempestade"].filter(Boolean).join(", ")}`
        : "",
      r.equipesNecessarias > 1 ? `${r.equipesNecessarias} equipes` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "sem requisitos"
  );
}

function EditorTipo({
  chave,
  req,
  editado,
}: {
  chave: string;
  req: RequisitosServico | undefined;
  editado: boolean;
}) {
  const setRequisito = useAppStore((s) => s.setRequisitoTipo);
  const atual: RequisitosServico = req ?? REQUISITOS_VAZIOS;
  const clima: LimitesClimaticos = atual.clima ?? {};
  const salvar = (patch: Partial<RequisitosServico>) => {
    const novo: RequisitosServico = { ...atual, ...patch };
    if (novo.clima && !Object.values(novo.clima).some((v) => v !== undefined && v !== false))
      delete novo.clima;
    setRequisito(chave, novo);
  };
  const setClima = (k: keyof LimitesClimaticos, v: number | boolean | undefined) => {
    const c: LimitesClimaticos = { ...clima };
    if (v === undefined || v === false) delete c[k];
    else (c as Record<string, number | boolean>)[k] = v;
    salvar({ clima: c });
  };
  return (
    <div className="grid gap-3 border-t p-3 sm:grid-cols-4">
      <CampoTexto
        className="sm:col-span-2"
        rotulo="Habilidades exigidas (código:nível)"
        valor={mapaParaTexto(Object.fromEntries(atual.habilidades.map((h) => [h.codigo, h.nivel])))}
        placeholder="ELETRICA:3"
        onCommit={(v) =>
          salvar({
            habilidades: Object.entries(textoParaMapa(v)).map(([codigo, nivel]) => ({
              codigo,
              nivel,
            })),
          })
        }
      />
      <CampoTexto
        className="sm:col-span-2"
        rotulo="Materiais (código:qtd)"
        valor={mapaParaTexto(
          Object.fromEntries(atual.materiais.map((m) => [m.codigo, m.quantidade])),
        )}
        placeholder="FUSIVEL:2"
        onCommit={(v) =>
          salvar({
            materiais: Object.entries(textoParaMapa(v)).map(([codigo, quantidade]) => ({
              codigo,
              quantidade,
            })),
          })
        }
      />
      <CampoNumero
        rotulo="Chuva máx."
        sufixo="mm/h"
        step={0.5}
        valor={clima.chuvaMmHMax}
        onChange={(v) => setClima("chuvaMmHMax", v)}
      />
      <CampoNumero
        rotulo="Chance de chuva máx."
        sufixo="%"
        step={5}
        valor={clima.probChuvaMaxPct}
        onChange={(v) => setClima("probChuvaMaxPct", v)}
      />
      <CampoNumero
        rotulo="Vento máx."
        sufixo="km/h"
        valor={clima.ventoKmhMax}
        onChange={(v) => setClima("ventoKmhMax", v)}
      />
      <CampoNumero
        rotulo="Rajada máx."
        sufixo="km/h"
        valor={clima.rajadaKmhMax}
        onChange={(v) => setClima("rajadaKmhMax", v)}
      />
      <CampoNumero
        rotulo="Equipes juntas"
        min={1}
        valor={atual.equipesNecessarias}
        onChange={(v) => salvar({ equipesNecessarias: Math.max(1, Math.round(v ?? 1)) })}
      />
      <CampoNumero
        rotulo="Temp. mín."
        sufixo="°C"
        min={-50}
        valor={clima.tempMinC}
        onChange={(v) => setClima("tempMinC", v)}
      />
      <CampoNumero
        rotulo="Temp. máx."
        sufixo="°C"
        min={-50}
        valor={clima.tempMaxC}
        onChange={(v) => setClima("tempMaxC", v)}
      />
      <label className="col-span-2 flex items-center gap-2 self-end pb-1.5 text-sm">
        <Checkbox
          checked={!!clima.semTempestade}
          onCheckedChange={(v) => setClima("semTempestade", v === true)}
        />{" "}
        Não executar com tempestade/raios
      </label>
      {editado && (
        <div className="sm:col-span-4">
          <Button type="button" variant="ghost" size="sm" onClick={() => setRequisito(chave, null)}>
            Voltar a usar a planilha
          </Button>
        </div>
      )}
    </div>
  );
}
