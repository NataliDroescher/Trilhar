/**
 * Server functions de tempo de viagem. O navegador chama estas funções; a execução acontece
 * no servidor (chaves de API e cache em disco ficam lá). O import dinâmico mantém o código
 * de servidor fora do bundle do navegador.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { LatLng } from "@/lib/domain/types";
import { compactarMatriz, expandirMatriz } from "./transporte";
import type { MatrizViagem } from "./tipos";

/**
 * Máximo de pontos por matriz. Compactada, a matriz de 1.500 pontos tem ~24 MB e cabe no
 * limite de 32 MB da resposta de server function; acima disso o navegador usa linha reta.
 */
export const MAX_PONTOS_MATRIZ = 1500;

const pontoZ = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
/** Anel de polígono [lng, lat] (área a evitar). */
const anel = z
  .array(z.tuple([z.number(), z.number()]))
  .min(4)
  .max(500);

const esquemaMatriz = z.object({
  provedor: z.enum(["ors", "osrm"]),
  pontos: z
    .array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }))
    .min(1)
    .max(MAX_PONTOS_MATRIZ),
});

export const infoViagemFn = createServerFn({ method: "GET" }).handler(async () => {
  const { infoViagem } = await import("@/server/viagem");
  return infoViagem();
});

export const matrizViagemFn = createServerFn({ method: "POST" })
  .validator(esquemaMatriz)
  .handler(async ({ data }) => {
    const { matrizServidor } = await import("@/server/viagem");
    const r = await matrizServidor(data.provedor, data.pontos);
    // Compacta: como arrays de números, matrizes grandes estouram o limite de serialização.
    return { ...r, matriz: compactarMatriz(r.matriz) };
  });

/** Pede a matriz ao servidor e já devolve no formato que o motor usa. */
export async function buscarMatrizServidor(p: {
  provedor: "ors" | "osrm";
  pontos: LatLng[];
}): Promise<{ matriz: MatrizViagem; requisicoes: number; aviso?: string }> {
  const r = await matrizViagemFn({ data: p });
  return {
    matriz: expandirMatriz(r.matriz),
    requisicoes: r.requisicoes,
    ...(r.aviso ? { aviso: r.aviso } : {}),
  };
}

export const tracadoRotaFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      provedor: z.enum(["ors", "osrm"]),
      pontos: z
        .array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }))
        .min(2)
        .max(300),
      evitar: z.array(anel).max(200).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { tracadoServidor } = await import("@/server/viagem");
    return tracadoServidor(data.provedor, data.pontos, data.evitar);
  });

/** Desvio real (pelas ruas, contornando os bloqueios) dos trechos que atravessam vias fechadas. */
export const desviosFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      trechos: z.array(z.object({ a: pontoZ, b: pontoZ })).max(2000),
      evitar: z.array(anel).max(200),
    }),
  )
  .handler(async ({ data }) => {
    const { desviosServidor } = await import("@/server/viagem");
    return desviosServidor(data.trechos, data.evitar);
  });

/** Interdições lidas do mapa público (KML). `forcar` ignora o cache de 15 minutos. */
export const bloqueiosMapaFn = createServerFn({ method: "POST" })
  .validator(z.object({ forcar: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { bloqueiosDoMapa } = await import("@/server/bloqueios");
    return bloqueiosDoMapa(data.forcar ?? false);
  });
