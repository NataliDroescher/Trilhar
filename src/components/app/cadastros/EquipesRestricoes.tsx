import { useState } from "react";
import type { Intervalo } from "@/lib/scheduling/modelo";
import { ChevronDown } from "lucide-react";
import { corEquipe } from "@/lib/domain/format";
import type { Equipe } from "@/lib/domain/types";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";
import {
  CampoHora,
  CampoNumero,
  CampoTexto,
  HHMMparaMin,
  mapaParaTexto,
  minParaHHMM,
  textoParaMapa,
} from "./campos";

/** Restrições de cada equipe: habilidades, jornada, almoço, hora extra, raio e estoque. */
export function EquipesRestricoes() {
  const equipes = useAppStore((s) => s.equipes);
  const [aberta, setAberta] = useState<string | null>(null);
  if (!equipes.length)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Nenhuma equipe cadastrada. Carregue equipes.xlsx ou cadastre na tela de Equipes.
      </p>
    );
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Valores editados aqui têm precedência sobre a planilha de equipes. Habilidades no formato{" "}
        <code>CODIGO:nível</code> (1 a 5), separadas por ponto e vírgula.
      </p>
      {equipes.map((e) => (
        <div key={e.id} className="rounded-lg border">
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
            onClick={() => setAberta(aberta === e.id ? null : e.id)}
            aria-expanded={aberta === e.id}
          >
            <span
              className="h-3 w-3 shrink-0 rounded-[3px]"
              style={{ background: corEquipe(e.cor) }}
            />
            <span className="font-semibold">{e.nome}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {resumo(e)}
            </span>
            {e.restricoesManuais && (
              <span className="rounded bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">
                editada
              </span>
            )}
            <ChevronDown
              className={cn("h-4 w-4 transition-transform", aberta === e.id && "rotate-180")}
            />
          </button>
          {aberta === e.id && <EditorEquipe equipe={e} />}
        </div>
      ))}
    </div>
  );
}

function resumo(e: Equipe): string {
  const partes = [
    Object.keys(e.habilidades ?? {}).length ? mapaParaTexto(e.habilidades) : "sem habilidades",
    e.inicioJornada ? `início ${e.inicioJornada}` : "",
    e.almoco ? `almoço ${minParaHHMM(e.almoco.inicioMin)}–${minParaHHMM(e.almoco.fimMin)}` : "",
    e.horaExtraMaxMin ? `HE ${e.horaExtraMaxMin} min` : "",
    e.raioMaxKm ? `raio ${e.raioMaxKm} km` : "",
  ];
  return partes.filter(Boolean).join(" · ");
}

function EditorEquipe({ equipe: e }: { equipe: Equipe }) {
  const atualizar = useAppStore((s) => s.atualizarEquipe);
  const set = (patch: Partial<Equipe>) => atualizar(e.id, { ...patch, restricoesManuais: true });
  return (
    <div className="grid gap-3 border-t p-3 sm:grid-cols-4">
      <CampoTexto
        className="sm:col-span-4"
        rotulo="Habilidades (código:nível)"
        valor={mapaParaTexto(e.habilidades)}
        placeholder="ELETRICA:3; PODA:2"
        onCommit={(v) => set({ habilidades: textoParaMapa(v) })}
      />
      <CampoHora
        rotulo="Início da jornada"
        valor={e.inicioJornada}
        onChange={(v) => set({ inicioJornada: v ?? "" })}
      />
      <CampoNumero
        rotulo="Jornada"
        sufixo="h"
        step={0.5}
        valor={e.jornadaHoras}
        onChange={(v) => v && set({ jornadaHoras: v })}
      />
      <CampoNumero
        rotulo="Hora extra máx."
        sufixo="min"
        step={15}
        valor={e.horaExtraMaxMin}
        onChange={(v) => set({ horaExtraMaxMin: v ?? 0 })}
        dica="0 = não permite hora extra"
      />
      <CampoNumero
        rotulo="Raio máximo"
        sufixo="km"
        valor={e.raioMaxKm}
        onChange={(v) => set({ raioMaxKm: v })}
        dica="Vazio = sem limite de raio"
      />
      <AlmocoEditor equipe={e} onChange={(almoco) => set({ almoco })} />
      <CampoTexto
        className="sm:col-span-4"
        rotulo="Estoque de materiais (código:qtd)"
        valor={e.estoque ? mapaParaTexto(e.estoque) : ""}
        placeholder="Vazio = estoque não controlado. Ex.: FUSIVEL:10; CABO:4"
        onCommit={(v) => set({ estoque: v.trim() ? textoParaMapa(v, 0) : undefined })}
      />
    </div>
  );
}

/** Almoço: só é gravado quando início e fim são válidos; limpar os dois remove o intervalo. */
function AlmocoEditor({
  equipe,
  onChange,
}: {
  equipe: Equipe;
  onChange: (a: Intervalo | undefined) => void;
}) {
  const a = equipe.almoco;
  const [inicio, setInicio] = useState(minParaHHMM(a?.inicioMin));
  const [fim, setFim] = useState(minParaHHMM(a?.fimMin));
  const [dur, setDur] = useState(a?.duracaoMin ?? 60);
  const aplicar = (i: string | undefined, f: string | undefined, d: number) => {
    const im = HHMMparaMin(i);
    const fm = HHMMparaMin(f);
    if (im === undefined && fm === undefined) onChange(undefined);
    else if (im !== undefined && fm !== undefined && fm > im)
      onChange({ inicioMin: im, fimMin: fm, duracaoMin: d });
  };
  return (
    <>
      <CampoHora
        rotulo="Almoço a partir de"
        valor={inicio}
        onChange={(v) => {
          setInicio(v);
          aplicar(v, fim, dur);
        }}
      />
      <CampoHora
        rotulo="Almoço terminar até"
        valor={fim}
        onChange={(v) => {
          setFim(v);
          aplicar(inicio, v, dur);
        }}
      />
      <CampoNumero
        rotulo="Duração do almoço"
        sufixo="min"
        step={15}
        valor={dur}
        onChange={(v) => {
          const d = v ?? 60;
          setDur(d);
          aplicar(inicio, fim, d);
        }}
      />
      <div className="self-end pb-1.5 text-[11px] text-muted-foreground">
        {a ? "Almoço considerado" : "Sem almoço"}
      </div>
    </>
  );
}
