/** O texto contém a busca, sem diferenciar maiúsculas/minúsculas nem acentos (busca vazia = sim). */
export function contemSemAcento(texto: unknown, busca: unknown): boolean {
  const b = normalizeKey(busca);
  return !b || normalizeKey(texto).includes(b);
}

/** Remove acentos, espaços e símbolos para comparar nomes de arquivos e colunas. */
export function normalizeKey(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export type TipoArquivo = "equipamentos" | "notas" | "prioridades" | "tempos" | "equipes";

export const ARQUIVOS_ESPERADOS: { tipo: TipoArquivo; nome: string; obrigatorio: boolean }[] = [
  { tipo: "equipamentos", nome: "equipamentos.xlsx", obrigatorio: true },
  { tipo: "notas", nome: "notas.xlsx", obrigatorio: true },
  { tipo: "prioridades", nome: "prioridades.xlsx", obrigatorio: true },
  { tipo: "tempos", nome: "tempos.xlsx", obrigatorio: true },
  { tipo: "equipes", nome: "equipes.xlsx", obrigatorio: false },
];

/** Identifica o tipo da planilha pelo nome do arquivo (ignora maiúsculas, acentos e extensão). */
export function identificarArquivo(fileName: string): TipoArquivo | null {
  const base = normalizeKey(fileName.replace(/\.(xlsx|xls|xlsm|csv)$/i, ""));
  for (const { tipo } of ARQUIVOS_ESPERADOS) {
    if (base === tipo || base.startsWith(tipo)) return tipo;
  }
  // singulares comuns
  const aliases: Record<string, TipoArquivo> = {
    equipamento: "equipamentos",
    nota: "notas",
    prioridade: "prioridades",
    tempo: "tempos",
    equipe: "equipes",
  };
  for (const [alias, tipo] of Object.entries(aliases)) {
    if (base === alias || base.startsWith(alias)) return tipo;
  }
  return null;
}

export function parseNumero(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const s = String(value).trim().replace(/\s/g, "").replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function parseData(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    // número de série do Excel
    const ms = Math.round((value - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const s = String(value).trim();
  const br = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (br) {
    const year = br[3]!.length === 2 ? 2000 + Number(br[3]) : Number(br[3]);
    const d = new Date(year, Number(br[2]) - 1, Number(br[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Notas concluídas/executadas (aparecem na aba "Executadas"; canceladas ficam de fora). */
export function statusExecutada(status: unknown): boolean {
  const s = normalizeKey(status);
  return (
    s.includes("conclu") ||
    s.includes("execut") ||
    s.includes("finaliz") ||
    s.includes("encerrad") ||
    s === "done"
  );
}

export function statusPendente(status: unknown): boolean {
  const s = normalizeKey(status);
  return s.includes("pend") || s.includes("abert") || s === "open" || s === "emaberto";
}

/**
 * Horário em minutos desde 00:00. Aceita "HH:MM", "HHhMM", "H", fração de dia do Excel
 * (0,5 = 12:00) e Date (usa a hora local).
 */
export function parseHora(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? null : value.getHours() * 60 + value.getMinutes();
  if (typeof value === "number") {
    if (value >= 0 && value < 1) return Math.round(value * 24 * 60);
    if (value >= 1 && value <= 24 && Number.isInteger(value)) return value * 60;
    return null;
  }
  const m = /^(\d{1,2})\s*(?:[:hH]\s*(\d{2})?)?\s*$/.exec(String(value).trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2] ?? 0);
  if (hh > 24 || mm > 59) return null;
  return hh * 60 + mm;
}

/**
 * Lista "CODIGO:valor; CODIGO2:valor" (separadores ; , | ou quebra de linha).
 * Sem valor usa `padrao`. Códigos ficam em maiúsculas sem acentos.
 */
export function parseListaCodigoValor(
  value: unknown,
  padrao = 1,
): { codigo: string; valor: number }[] {
  if (value === null || value === undefined || value === "") return [];
  const itens: { codigo: string; valor: number }[] = [];
  for (const parte of String(value).split(/[;,|\n]+/)) {
    const [cod, val] = parte.split(/[:=]/).map((x) => x.trim());
    if (!cod) continue;
    const codigo = cod.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, "_");
    const n = val === undefined || val === "" ? padrao : parseNumero(val);
    if (n !== null) itens.push({ codigo, valor: n });
  }
  return itens;
}

/** Lista de IDs separados por ; , | ou espaço. */
export function parseListaIds(value: unknown): string[] {
  if (value === null || value === undefined || value === "") return [];
  return String(value)
    .split(/[;,|\s]+/)
    .map((x) => x.trim().toUpperCase())
    .filter(Boolean);
}

export function parseSimNao(value: unknown): boolean | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value;
  const s = normalizeKey(value);
  if (["s", "sim", "y", "yes", "true", "1", "x", "verdadeiro"].includes(s)) return true;
  if (["n", "nao", "no", "false", "0", "falso"].includes(s)) return false;
  return null;
}
