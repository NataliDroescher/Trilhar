/**
 * Leitura automática de interdições publicadas em mapa KML — no RS, o mapa público de rodovias
 * com alteração de fluxo (Google My Maps alimentado por DAER, PRF, DNIT, EGR e Brigada Militar).
 * O My Maps exporta KML em https://www.google.com/maps/d/kml?mid=<ID>&forcekml=1.
 *
 * Cada marcador vira um bloqueio (ou lentidão) de duração indeterminada, válido enquanto estiver
 * no mapa: a cada leitura os bloqueios automáticos são substituídos pelos do mapa atual. Os
 * cadastrados à mão continuam como estão.
 *
 * Classificação pelo texto (nome, descrição e pasta do marcador):
 * - "liberado/liberada/normalizado" → ignorado;
 * - "parcial", "meia pista", "pare e siga", "lentidão" → lentidão (tempo ×1,5);
 * - o resto (bloqueio total, interditado, fechado, ponte caída…) → bloqueio.
 */
import type { LatLng } from "@/lib/domain/types";
import { normalizeKey } from "@/lib/excel/normalize";
import type { BloqueioViagem } from "./ajustes";
import type { Area } from "./geometria";

export const URL_MAPA_BLOQUEIOS_RS =
  "https://www.google.com/maps/d/kml?mid=1ZlKA__gK8tH-WY6mbDeQzltsiwao7Q8&forcekml=1";

/** Período "sem fim" dos bloqueios automáticos (valem enquanto estiverem no mapa). */
const INICIO_SEMPRE = "2000-01-01T00:00";
const FIM_SEMPRE = "2999-12-31T23:59";

export interface OpcoesKml {
  /** Raio (km) em volta de um marcador de ponto. Padrão 0,3. */
  raioPontoKm?: number;
  /** Largura (m) da faixa em volta de uma linha (trecho de rodovia). Padrão 60. */
  larguraViaM?: number;
  /** Prefixo do id (fonte). */
  fonte?: string;
}

function desescapar(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(xml: string, nome: string): string {
  const m = new RegExp(`<${nome}\\b[^>]*>([\\s\\S]*?)</${nome}>`, "i").exec(xml);
  return m ? desescapar(m[1]!) : "";
}

function coordenadas(trecho: string): LatLng[] {
  return trecho
    .trim()
    .split(/\s+/)
    .map((t) => t.split(",").map(Number))
    .filter((c) => c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]))
    .map(([lng, lat]) => ({ lat: lat!, lng: lng! }));
}

function areaDoMarcador(pm: string, o: Required<Omit<OpcoesKml, "fonte">>): Area | null {
  const pol =
    /<Polygon\b[\s\S]*?<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/i.exec(pm);
  if (pol) {
    const pontos = coordenadas(pol[1]!);
    if (pontos.length >= 3) return { tipo: "poligono", pontos };
  }
  const linha = /<LineString\b[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/i.exec(pm);
  if (linha) {
    const pontos = coordenadas(linha[1]!);
    if (pontos.length >= 2) return { tipo: "via", pontos, larguraM: o.larguraViaM };
  }
  const ponto = /<Point\b[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/i.exec(pm);
  if (ponto) {
    const [p] = coordenadas(ponto[1]!);
    if (p) return { tipo: "circulo", centro: p, raioKm: o.raioPontoKm };
  }
  return null;
}

export type ClasseInterdicao = "bloqueio" | "lentidao" | "liberado";

export function classificarInterdicao(texto: string): ClasseInterdicao {
  const k = normalizeKey(texto);
  if (/liberad|normalizad|reabert/.test(k) && !/naoliberad/.test(k)) return "liberado";
  if (/parcial|meiapista|pareesiga|lentid|desvionolocal|faixaunica/.test(k)) return "lentidao";
  return "bloqueio";
}

/** Converte o KML em bloqueios automáticos (pastas e marcadores aninhados são aceitos). */
export function lerBloqueiosKml(kml: string, opcoes: OpcoesKml = {}): BloqueioViagem[] {
  const o = {
    raioPontoKm: opcoes.raioPontoKm ?? 0.3,
    larguraViaM: opcoes.larguraViaM ?? 60,
  };
  const fonte = opcoes.fonte ?? "mapa";
  const r: BloqueioViagem[] = [];
  // Percorre aberturas/fechamentos de pasta e marcadores, guardando o nome da pasta atual.
  const re = /<Folder\b[^>]*>|<\/Folder>|<Placemark\b[^>]*>[\s\S]*?<\/Placemark>/gi;
  const pastas: string[] = [];
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(kml))) {
    const t = m[0];
    if (/^<Folder/i.test(t)) {
      // nome da pasta = primeira <name> logo depois da abertura
      const resto = kml.slice(re.lastIndex, re.lastIndex + 2000);
      const nome = /^\s*<name>([\s\S]*?)<\/name>/i.exec(resto);
      pastas.push(nome ? desescapar(nome[1]!) : "");
      continue;
    }
    if (/^<\/Folder/i.test(t)) {
      pastas.pop();
      continue;
    }
    n++;
    const nome = tag(t, "name");
    const descricao = tag(t, "description");
    const pasta = pastas.filter(Boolean).join(" / ");
    const classe = classificarInterdicao(`${pasta} ${nome} ${descricao}`);
    if (classe === "liberado") continue;
    const area = areaDoMarcador(t, o);
    if (!area) continue;
    const texto = [nome || "Interdição", descricao].filter(Boolean).join(" — ").slice(0, 300);
    const b: BloqueioViagem = {
      id: `${fonte}:${n}:${normalizeKey(nome).slice(0, 40)}`,
      descricao: pasta ? `${texto} [${pasta}]` : texto,
      ativo: true,
      tipo: classe,
      area,
      inicio: INICIO_SEMPRE,
      fim: FIM_SEMPRE,
      origem: "automatico",
    };
    if (classe === "lentidao") b.fator = 1.5;
    else b.desvioMin = 15;
    r.push(b);
  }
  return r;
}
