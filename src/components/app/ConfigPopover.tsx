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
          <div
            className="space-y-1"
            title="Somado uma vez por equipamento visitado, mesmo com várias notas"
          >
            <Label htmlFor="cfg-cena" className="text-xs">
              Montar a cena (min)
            </Label>
            <Input
              id="cfg-cena"
              type="number"
              min={0}
              step={5}
              className="h-8 tabular"
              value={cfg.tempoPreparoMin ?? 0}
              onChange={(e) => {
                const n = parseNumero(e.target.value);
                if (n !== null && n >= 0) setCfg({ tempoPreparoMin: n });
              }}
            />
          </div>
          <div
            className="col-span-2 space-y-1"
            title="Só ida, da base até o equipamento. Por estrada quando há cálculo de rota; senão linha reta × fator. 0 = sem limite."
          >
            <Label htmlFor="cfg-raio" className="text-xs">
              Distância máx. base → equipamento (km)
            </Label>
            <Input
              id="cfg-raio"
              type="number"
              min={0}
              step={5}
              className="h-8 tabular"
              value={cfg.raioMaxBaseKm ?? 0}
              onChange={(e) => {
                const n = parseNumero(e.target.value);
                if (n !== null && n >= 0) setCfg({ raioMaxBaseKm: n });
              }}
            />
          </div>
          <div
            className="col-span-2 flex items-center justify-between gap-2"
            title="Duas equipes nunca atendem a mesma cidade no mesmo dia (ou o mesmo bairro, nas cidades marcadas abaixo). Se não der, a nota fica sem atender."
          >
            <Label htmlFor="cfg-exclusiva" className="text-xs">
              Uma equipe por cidade no dia
            </Label>
            <Switch
              id="cfg-exclusiva"
              checked={cfg.exclusividadeTerritorio !== false}
              onCheckedChange={(v) => setCfg({ exclusividadeTerritorio: v })}
            />
          </div>
          <div
            className="col-span-2 space-y-1"
            title="Nestas cidades, equipes diferentes podem dividir a cidade, mas nunca o mesmo bairro. Separe por vírgula (nome ou código IBGE)."
          >
            <Label htmlFor="cfg-bairros" className="text-xs">
              Cidades divididas por bairro
            </Label>
            <Input
              id="cfg-bairros"
              className="h-8"
              placeholder="Ex.: Porto Alegre, Caxias do Sul"
              defaultValue={(cfg.cidadesPorBairro ?? []).join(", ")}
              onBlur={(e) =>
                setCfg({
                  cidadesPorBairro: e.target.value
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                })
              }
            />
          </div>
          <div
            className="col-span-2 space-y-1"
            title="Como medir a carga ao dividir as notas em regiões (uma por equipe): quantidade de notas, tempo estimado (serviço + preparo) ou distância até a base."
          >
            <Label htmlFor="cfg-criterio" className="text-xs">
              Equilibrar regiões por
            </Label>
            <select
              id="cfg-criterio"
              className="h-8 w-full rounded-md border bg-background px-2 text-sm"
              value={cfg.criterioCarga ?? "tempo"}
              onChange={(e) =>
                setCfg({ criterioCarga: e.target.value as "notas" | "tempo" | "distancia" })
              }
            >
              <option value="tempo">Tempo estimado</option>
              <option value="notas">Quantidade de notas</option>
              <option value="distancia">Distância até a base</option>
            </select>
          </div>
          <div
            className="space-y-1"
            title="Diferença de carga aceita entre a região de cada equipe e o alvo dela."
          >
            <Label htmlFor="cfg-tolerancia" className="text-xs">
              Tolerância (%)
            </Label>
            <Input
              id="cfg-tolerancia"
              type="number"
              min={0}
              step={5}
              className="h-8 tabular"
              value={cfg.toleranciaCargaPct ?? 15}
              onChange={(e) => {
                const n = parseNumero(e.target.value);
                if (n !== null && n >= 0) setCfg({ toleranciaCargaPct: n });
              }}
            />
          </div>
          <div
            className="space-y-1"
            title="Quantas tentativas de reparo de cruzamento, no máximo (linha reta e ruas). Cada tentativa pelas ruas pede traçados ao provedor."
          >
            <Label htmlFor="cfg-reparo" className="text-xs">
              Máx. tentativas de reparo
            </Label>
            <Input
              id="cfg-reparo"
              type="number"
              min={0}
              step={5}
              className="h-8 tabular"
              value={cfg.maxIteracoesReparo ?? 50}
              onChange={(e) => {
                const n = parseNumero(e.target.value);
                if (n !== null && n >= 0) setCfg({ maxIteracoesReparo: Math.round(n) });
              }}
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
          velocidade média. O tempo de montar a cena conta uma vez por equipamento visitado, não por
          nota. As notas são divididas em regiões, uma por equipe, para que rotas de equipes
          diferentes nunca se cruzem; além da distância máxima a equipe não recebe a nota.
        </p>
      </PopoverContent>
    </Popover>
  );
}
