import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { corEquipe } from "@/lib/domain/format";
import { parseNumero } from "@/lib/excel/normalize";
import { PADRAO_EQUIPE, useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/utils";

function CampoNum({
  rotulo,
  valor,
  onChange,
  sufixo,
  min = 0,
  step = 1,
}: {
  rotulo: string;
  valor: number;
  onChange: (v: number) => void;
  sufixo?: string;
  min?: number;
  step?: number;
}) {
  return (
    <label className="block">
      <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">{rotulo}</span>
      <div className="relative">
        <Input
          type="number"
          inputMode="decimal"
          min={min}
          step={step}
          value={Number.isFinite(valor) ? valor : ""}
          onChange={(e) => {
            const n = parseNumero(e.target.value);
            if (n !== null) onChange(n);
          }}
          className="h-8 pr-9 tabular text-sm"
        />
        {sufixo && (
          <span className="pointer-events-none absolute right-2 top-1.5 text-xs text-muted-foreground">
            {sufixo}
          </span>
        )}
      </div>
    </label>
  );
}

export function EquipesEditor() {
  const equipes = useAppStore((s) => s.equipes);
  const rotas = useAppStore((s) => s.rotas);
  const atualizar = useAppStore((s) => s.atualizarEquipe);
  const remover = useAppStore((s) => s.removerEquipe);
  const adicionar = useAppStore((s) => s.adicionarEquipe);
  const dataset = useAppStore((s) => s.dataset);
  const [novo, setNovo] = useState({ nome: "", lat: "", lng: "", jornada: "8" });
  const [mostrarNovo, setMostrarNovo] = useState(false);

  const centro = () => {
    const ps = dataset?.paradas ?? [];
    if (!ps.length) return;
    const lat = ps.reduce((s, p) => s + p.lat, 0) / ps.length;
    const lng = ps.reduce((s, p) => s + p.lng, 0) / ps.length;
    setNovo((n) => ({ ...n, lat: lat.toFixed(6), lng: lng.toFixed(6) }));
  };

  const salvarNovo = () => {
    const lat = parseNumero(novo.lat);
    const lng = parseNumero(novo.lng);
    const jornada = parseNumero(novo.jornada) ?? 8;
    if (
      !novo.nome.trim() ||
      lat === null ||
      lng === null ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      toast.error("Informe nome e base (latitude e longitude) válidos");
      return;
    }
    adicionar({
      id: `M-${Date.now().toString(36).toUpperCase()}`,
      nome: novo.nome.trim(),
      base: { lat, lng },
      jornadaHoras: jornada,
      ativa: true,
      manual: true,
      ...PADRAO_EQUIPE,
    });
    setNovo({ nome: "", lat: "", lng: "", jornada: "8" });
    setMostrarNovo(false);
  };

  return (
    <div className="space-y-2">
      {equipes.length === 0 && (
        <div className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          Nenhuma equipe. Inclua <b>equipes.xlsx</b> na pasta ou adicione manualmente.
        </div>
      )}
      {equipes.map((e) => (
        <div key={e.id} className={cn("rounded-lg border bg-card p-3", !e.ativa && "opacity-60")}>
          <div className="flex items-center gap-2">
            <Checkbox
              checked={e.ativa}
              onCheckedChange={(v) => atualizar(e.id, { ativa: !!v })}
              aria-label={`Equipe ${e.nome} trabalha amanhã`}
            />
            <button
              type="button"
              className="h-4 w-4 shrink-0 rounded-[4px] ring-1 ring-border"
              style={{ background: corEquipe(e.cor) }}
              title="Trocar cor"
              aria-label="Trocar cor da equipe"
              onClick={() => atualizar(e.id, { cor: (e.cor % 8) + 1 })}
            />
            <Input
              value={e.nome}
              onChange={(ev) => atualizar(e.id, { nome: ev.target.value })}
              className="h-8 flex-1 font-medium"
              aria-label="Nome da equipe"
            />
            <span className="tabular hidden text-[11px] text-muted-foreground sm:inline">
              {e.manual ? "manual" : e.id}
            </span>
            {e.manual && (
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                aria-label="Excluir equipe"
                onClick={() => remover(e.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <CampoNum
              rotulo="Máx. serviços"
              valor={e.maxServicos}
              onChange={(v) => atualizar(e.id, { maxServicos: Math.round(v) })}
            />
            <CampoNum
              rotulo="KM máximo"
              valor={e.kmMax}
              onChange={(v) => atualizar(e.id, { kmMax: v })}
              sufixo="km"
            />
            <CampoNum
              rotulo="Jornada"
              valor={e.jornadaHoras}
              onChange={(v) => atualizar(e.id, { jornadaHoras: v })}
              sufixo="h"
              step={0.5}
            />
          </div>
          <div className="tabular mt-1.5 text-[11px] text-muted-foreground">
            Base {e.base.lat.toFixed(5)}, {e.base.lng.toFixed(5)}
          </div>
        </div>
      ))}

      {mostrarNovo ? (
        <div className="space-y-2 rounded-lg border border-primary/40 bg-accent/40 p-3">
          <div className="text-sm font-semibold">Nova equipe</div>
          <div>
            <Label htmlFor="nova-nome" className="text-xs">
              Nome
            </Label>
            <Input
              id="nova-nome"
              value={novo.nome}
              onChange={(e) => setNovo({ ...novo, nome: e.target.value })}
              className="h-8"
              placeholder="Ex.: Equipe Foxtrot"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor="nova-lat" className="text-xs">
                Base latitude
              </Label>
              <Input
                id="nova-lat"
                value={novo.lat}
                onChange={(e) => setNovo({ ...novo, lat: e.target.value })}
                className="h-8 tabular"
                placeholder="-22,9056"
              />
            </div>
            <div>
              <Label htmlFor="nova-lng" className="text-xs">
                Base longitude
              </Label>
              <Input
                id="nova-lng"
                value={novo.lng}
                onChange={(e) => setNovo({ ...novo, lng: e.target.value })}
                className="h-8 tabular"
                placeholder="-47,0608"
              />
            </div>
            <div>
              <Label htmlFor="nova-jornada" className="text-xs">
                Jornada (h)
              </Label>
              <Input
                id="nova-jornada"
                value={novo.jornada}
                onChange={(e) => setNovo({ ...novo, jornada: e.target.value })}
                className="h-8 tabular"
              />
            </div>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <Button
              variant="link"
              size="sm"
              className="h-7 px-0 text-xs"
              onClick={centro}
              disabled={!dataset}
            >
              Usar o centro dos equipamentos
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setMostrarNovo(false)}>
                Cancelar
              </Button>
              <Button size="sm" onClick={salvarNovo}>
                Adicionar
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          className="w-full border-dashed"
          onClick={() => setMostrarNovo(true)}
        >
          <Plus className="h-4 w-4" /> Adicionar equipe manualmente
        </Button>
      )}
    </div>
  );
}
