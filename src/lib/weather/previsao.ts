import type { LatLng } from "@/lib/domain/types";
import type { ClimaFn } from "@/lib/scheduling/contexto";
import type { CondicaoClimatica } from "@/lib/scheduling/modelo";
import { celula, type CondicaoHoraria, type PrevisaoDoDia } from "./tipos";

/** "AAAA-MM-DDTHH:MM" → minutos desde 00:00 do dia `dia` (pode ser negativo/maior que 1440). */
export function minutosNoDia(hora: string, dia: string): number {
  const [d, hm] = hora.split("T");
  const [h, m] = (hm ?? "00:00").split(":").map(Number);
  const dias = Math.round(
    (Date.parse(`${d}T00:00:00Z`) - Date.parse(`${dia}T00:00:00Z`)) / 86_400_000,
  );
  return dias * 1440 + (h ?? 0) * 60 + (m ?? 0);
}

export function paraCondicao(c: CondicaoHoraria, dia: string): CondicaoClimatica {
  return {
    inicioMin: minutosNoDia(c.hora, dia),
    chuvaMmH: c.chuvaMmH,
    ventoKmh: c.ventoKmh,
    rajadaKmh: c.rajadaKmh,
    tempestade: c.tempestade,
    tempC: c.tempC,
    probChuvaPct: c.probChuvaPct,
  };
}

/**
 * Função de clima síncrona para o motor: devolve as horas previstas que cobrem [inicio, fim)
 * na célula do local, ou null se não houver previsão para aquele lugar/horário.
 */
export function climaDaPrevisao(previsao: PrevisaoDoDia | null): ClimaFn | undefined {
  if (!previsao) return undefined;
  const porCelula = new Map<string, CondicaoClimatica[]>();
  for (const [chave, horas] of Object.entries(previsao.celulas))
    porCelula.set(
      chave,
      horas.map((h) => paraCondicao(h, previsao.dia)).sort((a, b) => a.inicioMin - b.inicioMin),
    );
  return (local: LatLng, inicioMin: number, fimMin: number) => {
    const horas = porCelula.get(celula(local, previsao.passo).chave);
    if (!horas?.length) return null;
    const fim = Math.max(fimMin, inicioMin + 1);
    const cobertas = horas.filter((h) => h.inicioMin < fim && h.inicioMin + 60 > inicioMin);
    // Sem horas cobrindo todo o intervalo = sem previsão suficiente.
    if (
      !cobertas.length ||
      cobertas[0]!.inicioMin > inicioMin ||
      cobertas[cobertas.length - 1]!.inicioMin + 60 < fim
    )
      return null;
    return cobertas;
  };
}

/** Pontos (centros de célula) a consultar para cobrir os locais, sem repetição. */
export function celulasDosLocais(
  locais: LatLng[],
  passo: number,
): { chave: string; centro: LatLng }[] {
  const m = new Map<string, LatLng>();
  for (const p of locais) {
    const c = celula(p, passo);
    if (!m.has(c.chave)) m.set(c.chave, c.centro);
  }
  return [...m].map(([chave, centro]) => ({ chave, centro }));
}

/** Resumo de uma lista de horas (pior caso): para evidência diária e exibição. */
export function piorCaso(horas: CondicaoHoraria[]) {
  return {
    chuvaMmH: Math.max(0, ...horas.map((h) => h.chuvaMmH)),
    ventoKmh: Math.max(0, ...horas.map((h) => h.ventoKmh)),
    rajadaKmh: Math.max(0, ...horas.map((h) => h.rajadaKmh)),
    tempestade: horas.some((h) => h.tempestade),
    tempMinC: horas.length ? Math.min(...horas.map((h) => h.tempC)) : 0,
    tempMaxC: horas.length ? Math.max(...horas.map((h) => h.tempC)) : 0,
  };
}
