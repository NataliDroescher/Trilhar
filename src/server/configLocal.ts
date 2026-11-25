/**
 * Configuração local feita pela própria tela (sem editar arquivos à mão).
 *
 * Só é permitida quando o app é acessado pela própria máquina (localhost): gravar o .env e
 * executar o Docker são ações de administração e não devem ficar expostas se o app for
 * publicado em um servidor. Nesse caso, configure as variáveis de ambiente do servidor.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getRequest } from "@tanstack/react-start/server";

const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function exigirAcessoLocal(): void {
  if (process.env["PERMITIR_CONFIG_REMOTA"] === "true") return;
  let host = "";
  try {
    host = new URL(getRequest().url).hostname;
  } catch {
    host = "";
  }
  if (!HOSTS_LOCAIS.has(host))
    throw new Error(
      "Configuração pela tela só é permitida acessando o app pela própria máquina (localhost).",
    );
}

export const caminhoEnv = () => path.resolve(process.cwd(), ".env");

/**
 * Grava/atualiza variáveis no .env do projeto, preservando as demais linhas e comentários,
 * e aplica no processo atual (sem precisar reiniciar o app).
 */
export async function atualizarEnv(
  valores: Record<string, string>,
  arquivo = caminhoEnv(),
): Promise<void> {
  let texto = "";
  try {
    texto = await readFile(arquivo, "utf8");
  } catch {
    texto = "";
  }
  const linhas = texto.split(/\r?\n/);
  const pendentes = new Map(Object.entries(valores));
  const novas = linhas.map((l) => {
    const m = /^\s*([A-Z0-9_]+)\s*=/.exec(l);
    if (m && pendentes.has(m[1]!)) {
      const v = pendentes.get(m[1]!)!;
      pendentes.delete(m[1]!);
      return `${m[1]}=${v}`;
    }
    return l;
  });
  while (novas.length && novas[novas.length - 1] === "") novas.pop();
  for (const [k, v] of pendentes) novas.push(`${k}=${v}`);
  await writeFile(arquivo, `${novas.join("\n")}\n`, "utf8");
  for (const [k, v] of Object.entries(valores)) process.env[k] = v;
}

export function mascarar(chave: string | undefined): string | null {
  if (!chave) return null;
  return chave.length <= 8 ? "••••" : `${chave.slice(0, 4)}••••${chave.slice(-4)}`;
}
