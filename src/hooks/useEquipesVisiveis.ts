import { useMemo } from "react";
import { equipesVisiveisEfetivas, useAppStore } from "@/store/useAppStore";

/** Equipes que o planejador deixou visíveis no menu Equipes (null = todas). */
export function useEquipesVisiveis(): ReadonlySet<string> | null {
  const escolhidas = useAppStore((s) => s.equipesVisiveis);
  const rotas = useAppStore((s) => s.rotas);
  return useMemo(() => equipesVisiveisEfetivas(escolhidas, rotas), [escolhidas, rotas]);
}
