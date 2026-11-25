import type { LatLng, Parada } from "@/lib/domain/types";
import { celula, type PrevisaoDoDia } from "./tipos";

/** Locais que precisam de previsão: só visitas com limite climático (economiza cota). */
export function locaisComLimite(paradas: Parada[]): LatLng[] {
  return paradas.filter((p) => p.requisitos?.clima).map((p) => ({ lat: p.lat, lng: p.lng }));
}

/** A previsão carregada cobre o dia e todos os locais? (e não está velha) */
export function previsaoCobre(
  prev: PrevisaoDoDia | null,
  dia: string,
  locais: LatLng[],
  maxIdadeMin = 60,
): boolean {
  if (!prev || prev.dia !== dia) return false;
  if (Date.now() - Date.parse(prev.obtidaEm) > maxIdadeMin * 60_000) return false;
  return locais.every((p) => prev.celulas[celula(p, prev.passo).chave]);
}

/** Obtém a previsão do dia para os locais (vazio → null, sem chamar o servidor). */
export async function carregarPrevisao(
  paradas: Parada[],
  dia: string,
  atual: PrevisaoDoDia | null,
  buscar: (p: { dia: string; locais: LatLng[] }) => Promise<PrevisaoDoDia>,
): Promise<PrevisaoDoDia | null> {
  const locais = locaisComLimite(paradas);
  if (!locais.length) return null;
  if (previsaoCobre(atual, dia, locais)) return atual;
  return buscar({ dia, locais });
}
