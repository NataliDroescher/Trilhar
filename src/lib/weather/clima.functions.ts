/**
 * Server functions de clima. A execução acontece no servidor (cache em disco, cota e evidências);
 * o import dinâmico mantém esse código fora do bundle do navegador.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const ponto = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const infoClimaFn = createServerFn({ method: "GET" }).handler(async () => {
  const { infoClima } = await import("@/server/clima");
  return infoClima();
});

export const previsaoClimaFn = createServerFn({ method: "POST" })
  .validator(z.object({ dia, locais: z.array(ponto).max(2000) }))
  .handler(async ({ data }) => {
    const { previsaoServidor } = await import("@/server/clima");
    return previsaoServidor(data.locais, data.dia);
  });

/** Previsão de vários dias (até 16) para achar o próximo dia bom das notas barradas pelo clima. */
export const previsaoPeriodoFn = createServerFn({ method: "POST" })
  .validator(z.object({ inicio: dia, fim: dia, locais: z.array(ponto).max(2000) }))
  .handler(async ({ data }) => {
    const { previsaoPeriodoServidor } = await import("@/server/clima");
    return previsaoPeriodoServidor(data.locais, data.inicio, data.fim);
  });

/**
 * Registra o clima na execução de uma nota. Também é o ponto de entrada para o futuro app da
 * equipe enviar o instante exato da conclusão ("AAAA-MM-DDTHH:MM").
 */
export const registrarClimaExecucaoFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      notaId: z.string().min(1).max(100),
      local: ponto,
      instante: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?/),
    }),
  )
  .handler(async ({ data }) => {
    const { registrarEvidencia } = await import("@/server/clima");
    return registrarEvidencia(data.notaId, data.local, data.instante);
  });

export const listarEvidenciasClimaFn = createServerFn({ method: "GET" }).handler(async () => {
  const { listarEvidencias } = await import("@/server/clima");
  return listarEvidencias();
});
