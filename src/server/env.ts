/**
 * Variáveis de ambiente do servidor.
 *
 * Execução local: lê o .env do projeto (o Vite só expõe as variáveis VITE_* ao navegador) e o
 * relê quando o arquivo muda — assim uma chave gravada depois que o app subiu já vale.
 * Variáveis definidas no ambiente do sistema antes de o app subir têm precedência.
 */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

const doSistema = new Set(Object.keys(process.env));
let mtimeEnv = -1;
function carregarEnvLocal() {
  const arquivo = path.resolve(process.cwd(), ".env");
  let mtime = 0;
  try {
    mtime = statSync(arquivo).mtimeMs;
  } catch {
    return; // sem .env: usa só o ambiente
  }
  if (mtime === mtimeEnv) return;
  mtimeEnv = mtime;
  try {
    const valores = parseEnv(readFileSync(arquivo, "utf8"));
    for (const [k, v] of Object.entries(valores)) if (!doSistema.has(k)) process.env[k] = v;
  } catch {
    /* .env ilegível: mantém o que já havia */
  }
}

export const env = (k: string): string | undefined => {
  carregarEnvLocal();
  return process.env[k]?.trim() || undefined;
};

export const num = (k: string, padrao: number): number => {
  const n = Number(env(k));
  return Number.isFinite(n) && n > 0 ? n : padrao;
};
