import { readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import type { Equipe } from "@/lib/domain/types";
import { construirDataset, type Linha, type PlanilhaLida } from "@/lib/excel/buildDataset";
import { identificarArquivo } from "@/lib/excel/normalize";
import { ARQUIVOS_EXEMPLO } from "@/lib/excel/readFiles";

/**
 * Lê as planilhas de exemplo de public/exemplo (mesmo caminho usado pelo app no navegador).
 * `pasta` (relativa à raiz do projeto) lê outro conjunto, ex.: "dados/simulacao-rs".
 */
export function carregarExemplo(pasta = "public/exemplo") {
  const planilhas: PlanilhaLida[] = ARQUIVOS_EXEMPLO.map((nome) => {
    const buffer = readFileSync(path.resolve(__dirname, "../../..", pasta, nome));
    const wb = XLSX.read(buffer, { type: "buffer", cellDates: true });
    const sheet = wb.Sheets[wb.SheetNames[0]!]!;
    return {
      arquivo: nome,
      tipo: identificarArquivo(nome)!,
      linhas: XLSX.utils.sheet_to_json<Linha>(sheet, { defval: null, raw: true }),
    };
  });
  return construirDataset(planilhas);
}

/** Equipes do exemplo com os padrões que a store aplica (maxServicos 10, kmMax 120). */
export function equipesExemplo(over: Partial<Equipe> = {}, pasta?: string): Equipe[] {
  const { dataset } = carregarExemplo(pasta);
  return dataset.equipesFonte.map((f, i) => ({
    ...f,
    maxServicos: f.maxServicos ?? 10,
    kmMax: f.kmMax ?? 120,
    ativa: true,
    manual: false,
    cor: i + 1,
    ...over,
  }));
}
