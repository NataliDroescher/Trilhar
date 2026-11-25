/**
 * Server functions de tempo de viagem. O navegador chama estas funções; a execução acontece
 * no servidor (chaves de API e cache em disco ficam lá). O import dinâmico mantém o código
 * de servidor fora do bundle do navegador.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const esquemaMatriz = z.object({
  provedor: z.enum(["ors", "osrm"]),
  pontos: z
    .array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }))
    .min(1)
    .max(1500),
});

export const infoViagemFn = createServerFn({ method: "GET" }).handler(async () => {
  const { infoViagem } = await import("@/server/viagem");
  return infoViagem();
});

export const matrizViagemFn = createServerFn({ method: "POST" })
  .validator(esquemaMatriz)
  .handler(async ({ data }) => {
    const { matrizServidor } = await import("@/server/viagem");
    return matrizServidor(data.provedor, data.pontos);
  });

export const tracadoRotaFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      provedor: z.enum(["ors", "osrm"]),
      pontos: z
        .array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }))
        .min(2)
        .max(300),
    }),
  )
  .handler(async ({ data }) => {
    const { tracadoServidor } = await import("@/server/viagem");
    return tracadoServidor(data.provedor, data.pontos);
  });
