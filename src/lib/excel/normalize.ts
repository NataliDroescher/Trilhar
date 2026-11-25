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
  return s.includes("conclu") || s.includes("execut") || s.includes("finaliz") || s.includes("encerrad") || s === "done";
}

export function statusPendente(status: unknown): boolean {
  const s = normalizeKey(status);
  return s.includes("pend") || s.includes("abert") || s === "open" || s === "emaberto";
}
