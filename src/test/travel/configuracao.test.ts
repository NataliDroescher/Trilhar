// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let urlRequisicao = "http://localhost:3000/_serverFn/x";
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => new Request(urlRequisicao) }));

describe("configuração dos provedores pela tela", () => {
  let pasta = "";
  let cwd: () => string;

  beforeAll(async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "config-"));
    cwd = process.cwd;
    process.cwd = () => pasta;
  });
  afterAll(async () => {
    process.cwd = cwd;
    vi.unstubAllGlobals();
    delete process.env["ORS_API_KEY"];
    delete process.env["TRAVEL_PROVIDER"];
    delete process.env["OSRM_URL"];
    await rm(pasta, { recursive: true, force: true });
  });
  beforeEach(() => {
    urlRequisicao = "http://localhost:3000/_serverFn/x";
  });

  it("atualizarEnv troca só as chaves pedidas e preserva o resto", async () => {
    const { atualizarEnv } = await import("@/server/configLocal");
    const arquivo = path.join(pasta, ".env");
    await writeFile(arquivo, "# comentário\nOUTRA=1\nORS_API_KEY=antiga\n");
    await atualizarEnv({ ORS_API_KEY: "nova", OSRM_URL: "http://x:5000" }, arquivo);
    expect(await readFile(arquivo, "utf8")).toBe("# comentário\nOUTRA=1\nORS_API_KEY=nova\nOSRM_URL=http://x:5000\n");
    expect(process.env["ORS_API_KEY"]).toBe("nova");
  });

  it("só salva a chave do ORS depois de uma consulta real bem-sucedida", async () => {
    const { salvarChaveOrs } = await import("@/server/configViagem");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("chave inválida", { status: 403 })));
    await expect(salvarChaveOrs("x".repeat(40))).rejects.toThrow(/chave inválida/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ distances: [[1.4]], durations: [[180]] }))));
    await expect(salvarChaveOrs("k".repeat(40))).resolves.toEqual({ ok: true, minutos: 3 });
    const env = await readFile(path.join(pasta, ".env"), "utf8");
    expect(env).toContain(`ORS_API_KEY=${"k".repeat(40)}`);
    expect(env).toContain("TRAVEL_PROVIDER=ors");
  });

  it("recusa chave curta e o servidor público de demonstração do OSRM", async () => {
    const { conectarOsrm, salvarChaveOrs } = await import("@/server/configViagem");
    await expect(salvarChaveOrs("curta")).rejects.toThrow(/incompleta/);
    await expect(conectarOsrm("https://router.project-osrm.org")).rejects.toThrow(/demonstração/);
  });

  it("bloqueia configuração quando o acesso não é pela própria máquina", async () => {
    urlRequisicao = "http://192.168.0.10:3000/_serverFn/x";
    const { salvarChaveOrs } = await import("@/server/configViagem");
    await expect(salvarChaveOrs("k".repeat(40))).rejects.toThrow(/própria máquina/);
  });

  it("conecta a um OSRM existente só se ele responder", async () => {
    const { conectarOsrm } = await import("@/server/configViagem");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("recusado"); }));
    await expect(conectarOsrm("http://localhost:5999")).rejects.toThrow(/Nenhum OSRM respondeu/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "Ok" }))));
    await conectarOsrm("http://servidor:5000/");
    expect(process.env["OSRM_URL"]).toBe("http://servidor:5000");
  });
});
