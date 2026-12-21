import { minParaHora } from "@/lib/routing/metrics";
import type { CondicaoClimatica, LimitesClimaticos, Violacao } from "../modelo";
import type { RestricaoDura } from "./tipos";

/** Lista os limites ultrapassados por uma condição prevista (vazio = condição aceitável). */
export function limitesUltrapassados(limites: LimitesClimaticos, c: CondicaoClimatica): string[] {
  const r: string[] = [];
  if (limites.chuvaMmHMax !== undefined && c.chuvaMmH > limites.chuvaMmHMax)
    r.push(`chuva ${c.chuvaMmH} mm/h > ${limites.chuvaMmHMax}`);
  if (limites.ventoKmhMax !== undefined && c.ventoKmh > limites.ventoKmhMax)
    r.push(`vento ${c.ventoKmh} km/h > ${limites.ventoKmhMax}`);
  if (limites.rajadaKmhMax !== undefined && c.rajadaKmh > limites.rajadaKmhMax)
    r.push(`rajada ${c.rajadaKmh} km/h > ${limites.rajadaKmhMax}`);
  if (limites.semTempestade && c.tempestade) r.push("tempestade/raios");
  if (limites.probChuvaMaxPct !== undefined) {
    // Sem a probabilidade (provedor não informou), qualquer chuva prevista conta como certa.
    if (c.probChuvaPct !== undefined && c.probChuvaPct !== null) {
      if (c.probChuvaPct > limites.probChuvaMaxPct)
        r.push(`chance de chuva ${c.probChuvaPct}% > ${limites.probChuvaMaxPct}%`);
    } else if (c.chuvaMmH > 0) r.push(`chuva prevista ${c.chuvaMmH} mm/h (sem probabilidade)`);
  }
  if (limites.tempMinC !== undefined && c.tempC < limites.tempMinC)
    r.push(`temperatura ${c.tempC} °C < ${limites.tempMinC}`);
  if (limites.tempMaxC !== undefined && c.tempC > limites.tempMaxC)
    r.push(`temperatura ${c.tempC} °C > ${limites.tempMaxC}`);
  return r;
}

/**
 * Nota com limite climático só pode ser executada em horário cuja previsão respeite o limite.
 * Sem previsão disponível, segue `cfg.climaSemPrevisao` ("permitir" por padrão).
 */
export const restricaoClima: RestricaoDura = {
  codigo: "CLIMA",
  descricao: "Restrição climática impeditiva",
  rota(rota, ctx) {
    const violacoes: Violacao[] = [];
    for (const p of rota.passos) {
      const limites = p.visita.requisitos?.clima;
      if (!limites) continue;
      const previsao = ctx.clima?.(p.visita, p.inicioMin, p.fimMin) ?? null;
      if (!previsao) {
        if (ctx.cfg.climaSemPrevisao === "bloquear")
          violacoes.push({
            codigo: "CLIMA",
            visitaId: p.visita.id,
            mensagem: "Sem previsão do tempo disponível para validar o limite climático",
          });
        continue;
      }
      for (const c of previsao) {
        const motivos = limitesUltrapassados(limites, c);
        if (motivos.length) {
          violacoes.push({
            codigo: "CLIMA",
            visitaId: p.visita.id,
            mensagem: `Previsão às ${minParaHora(c.inicioMin)}: ${motivos.join(", ")}`,
          });
          break;
        }
      }
    }
    return violacoes;
  },
};
