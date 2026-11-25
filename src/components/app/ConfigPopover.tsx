import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { parseNumero } from "@/lib/excel/normalize";
import { useAppStore } from "@/store/useAppStore";

export function ConfigPopover() {
  const cfg = useAppStore((s) => s.cfg);
  const setCfg = useAppStore((s) => s.setCfg);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="header" size="icon" aria-label="Configurações de cálculo">
          <Settings2 className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3">
        <div className="font-display text-sm font-semibold">Cálculo de rotas</div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="cfg-fator" className="text-xs">
              Fator de correção
            </Label>
            <Input
              id="cfg-fator"
              type="number"
              step={0.05}
              min={1}
              className="h-8 tabular"
              value={cfg.fatorCorrecao}
              onChange={(e) => {
                const n = parseNumero(e.target.value);
                if (n && n > 0) setCfg({ fatorCorrecao: n });
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="cfg-vel" className="text-xs">
              Velocidade (km/h)
            </Label>
            <Input
              id="cfg-vel"
              type="number"
              min={5}
              className="h-8 tabular"
              value={cfg.velocidadeKmh}
              onChange={(e) => {
                const n = parseNumero(e.target.value);
                if (n && n > 0) setCfg({ velocidadeKmh: n });
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="cfg-hora" className="text-xs">
              Horário inicial
            </Label>
            <Input
              id="cfg-hora"
              type="time"
              className="h-8 tabular"
              value={cfg.horaInicio}
              onChange={(e) => e.target.value && setCfg({ horaInicio: e.target.value })}
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="cfg-retorno" className="text-xs font-normal">
            Contar volta à base
          </Label>
          <Switch
            id="cfg-retorno"
            checked={cfg.retornarBase}
            onCheckedChange={(v) => setCfg({ retornarBase: v })}
          />
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Distância em linha reta (Haversine) × fator. Tempo de deslocamento estimado pela
          velocidade média.
        </p>
      </PopoverContent>
    </Popover>
  );
}
