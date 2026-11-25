/**
 * Server functions para configurar os provedores de viagem pela tela (só acesso local).
 * O código de servidor é importado dentro dos handlers para não entrar no bundle do navegador.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const statusConfigViagemFn = createServerFn({ method: "GET" }).handler(async () => {
  const { statusConfigViagem } = await import("@/server/configViagem");
  return statusConfigViagem();
});

export const salvarChaveOrsFn = createServerFn({ method: "POST" })
  .validator(z.object({ chave: z.string().min(1).max(500) }))
  .handler(async ({ data }) => {
    const { salvarChaveOrs } = await import("@/server/configViagem");
    return salvarChaveOrs(data.chave);
  });

export const removerChaveOrsFn = createServerFn({ method: "POST" }).handler(async () => {
  const { removerChaveOrs } = await import("@/server/configViagem");
  await removerChaveOrs();
  return { ok: true };
});

export const conectarOsrmFn = createServerFn({ method: "POST" })
  .validator(z.object({ url: z.string().min(1).max(300) }))
  .handler(async ({ data }) => {
    const { conectarOsrm } = await import("@/server/configViagem");
    await conectarOsrm(data.url);
    return { ok: true };
  });

export const iniciarOsrmFn = createServerFn({ method: "POST" })
  .validator(z.object({ regiao: z.enum(["porto_alegre", "sul"]) }))
  .handler(async ({ data }) => {
    const { exigirAcessoLocal } = await import("@/server/configLocal");
    exigirAcessoLocal();
    const { iniciarOsrm } = await import("@/server/osrmSetup");
    return iniciarOsrm(data.regiao);
  });

export const statusOsrmFn = createServerFn({ method: "GET" }).handler(async () => {
  const { statusOsrm } = await import("@/server/osrmSetup");
  return statusOsrm();
});

export const pararOsrmFn = createServerFn({ method: "POST" }).handler(async () => {
  const { exigirAcessoLocal } = await import("@/server/configLocal");
  exigirAcessoLocal();
  const { pararOsrm } = await import("@/server/osrmSetup");
  await pararOsrm();
  return { ok: true };
});
