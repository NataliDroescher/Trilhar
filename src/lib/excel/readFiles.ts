import * as XLSX from "xlsx";
import { identificarArquivo } from "./normalize";
import type { Linha, PlanilhaLida } from "./buildDataset";

/** Lê os arquivos Excel no navegador e identifica cada planilha pelo nome. */
export async function lerArquivos(files: File[]): Promise<{ planilhas: PlanilhaLida[]; ignorados: string[] }> {
  const planilhas: PlanilhaLida[] = [];
  const ignorados: string[] = [];
  for (const file of files) {
    if (!/\.(xlsx|xls|xlsm|csv)$/i.test(file.name) || file.name.startsWith("~$")) continue;
    const tipo = identificarArquivo(file.name);
    if (!tipo) {
      ignorados.push(file.name);
      continue;
    }
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array", cellDates: true });
    const nomeAba = wb.SheetNames[0];
    const sheet = nomeAba ? wb.Sheets[nomeAba] : undefined;
    if (!sheet) {
      ignorados.push(file.name);
      continue;
    }
    const linhas = XLSX.utils.sheet_to_json<Linha>(sheet, { defval: null, raw: true });
    planilhas.push({ arquivo: file.name, tipo, linhas });
  }
  return { planilhas, ignorados };
}

type DirHandle = {
  values: () => AsyncIterable<{ kind: string; name: string; getFile?: () => Promise<File> }>;
  name: string;
};

export async function arquivosDaPasta(handle: unknown): Promise<File[]> {
  const dir = handle as DirHandle;
  const files: File[] = [];
  for await (const entry of dir.values()) {
    if (entry.kind === "file" && entry.getFile) files.push(await entry.getFile());
  }
  return files;
}

export function suportaSeletorPasta(): boolean {
  if (typeof window === "undefined") return false;
  if (!("showDirectoryPicker" in window)) return false;
  // Em iframes de outra origem o seletor é bloqueado pelo navegador.
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

export const ARQUIVOS_EXEMPLO = [
  "equipamentos.xlsx",
  "notas.xlsx",
  "prioridades.xlsx",
  "tempos.xlsx",
  "equipes.xlsx",
];

export async function baixarExemplo(): Promise<File[]> {
  return Promise.all(
    ARQUIVOS_EXEMPLO.map(async (nome) => {
      const res = await fetch(`/exemplo/${nome}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Não foi possível carregar ${nome}`);
      const blob = await res.blob();
      return new File([blob], nome);
    }),
  );
}
