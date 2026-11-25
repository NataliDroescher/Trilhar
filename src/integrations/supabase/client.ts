import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

/**
 * Cliente Supabase do navegador/SSR.
 * Variáveis: VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (públicas, vão para o navegador).
 * No servidor também aceita SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY.
 */
function createSupabaseClient() {
  const SUPABASE_URL = import.meta.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"];
  const SUPABASE_PUBLISHABLE_KEY =
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"];

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    const missing = [
      ...(!SUPABASE_URL ? ["VITE_SUPABASE_URL"] : []),
      ...(!SUPABASE_PUBLISHABLE_KEY ? ["VITE_SUPABASE_PUBLISHABLE_KEY"] : []),
    ];
    const message = `Variável(is) de ambiente do Supabase ausente(s): ${missing.join(", ")}. Veja .env.example.`;
    console.error(`[Supabase] ${message}`);
    throw new Error(message);
  }

  const noNavegador = typeof window !== "undefined";
  return createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: noNavegador,
      autoRefreshToken: noNavegador,
      detectSessionInUrl: noNavegador,
    },
  });
}

let _supabase: ReturnType<typeof createSupabaseClient> | undefined;

// Importe assim: import { supabase } from "@/integrations/supabase/client";
export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, prop, receiver) {
    if (!_supabase) _supabase = createSupabaseClient();
    return Reflect.get(_supabase, prop, receiver);
  },
});
