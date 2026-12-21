/**
 * Server function de cidade/bairro. A execução fica no servidor (malhas e cache em disco);
 * o import dinâmico mantém esse código fora do bundle do navegador.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const localizarPontosFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      pontos: z
        .array(
          z.object({
            id: z.string().min(1).max(100),
            lat: z.number().min(-90).max(90),
            lng: z.number().min(-180).max(180),
          }),
        )
        .max(5000),
    }),
  )
  .handler(async ({ data }) => {
    const { localizarPontos } = await import("@/server/territorio");
    return localizarPontos(data.pontos);
  });
