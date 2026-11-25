import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";
import path from "node:path";

/**
 * Configuração explícita do Vite (substitui o wrapper do Lovable).
 *
 * Deploy: o nitro gera o servidor em .output/. O alvo padrão é Node (`node-server`),
 * que roda em qualquer VPS/container ao lado do OSRM. Para outro alvo, defina
 * NITRO_PRESET (ex.: `cloudflare-module`, `vercel`, `netlify`).
 */
export default defineConfig(({ command, mode }) => {
  // Só variáveis VITE_* vão para o navegador; o restante fica no servidor via process.env.
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const define = Object.fromEntries(
    Object.entries(env).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)]),
  );

  return {
    define,
    plugins: [
      tailwindcss(),
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      tanstackStart({
        server: { entry: "server" },
        // Módulos em **/server/** (chaves de API, chamadas externas) nunca entram no bundle do navegador.
        importProtection: {
          behavior: "error",
          client: { files: ["**/server/**"], specifiers: ["server-only"] },
        },
      }),
      ...(command === "build"
        ? [nitro({ preset: process.env["NITRO_PRESET"] || "node-server" })]
        : []),
      viteReact(),
    ],
    css: { transformer: "lightningcss" },
    resolve: {
      alias: { "@": path.resolve(process.cwd(), "src") },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    server: { port: 3000 },
  };
});
