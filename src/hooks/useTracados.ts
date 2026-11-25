import { useEffect, useMemo, useState } from "react";
import type { LatLng, Parada } from "@/lib/domain/types";
import { chaveTracado, dividirEmTrechos } from "@/lib/travel/tracado";
import { tracadoRotaFn } from "@/lib/travel/viagem.functions";
import { useAppStore } from "@/store/useAppStore";

export interface TracadoEquipe {
  /** Um trecho (lista de coordenadas pelas ruas) por perna: base→1ª parada, 1ª→2ª, … */
  trechos: LatLng[][];
  /** Último trecho é a volta à base. */
  comRetorno: boolean;
}

export type StatusTracado = "linha_reta" | "carregando" | "ruas" | "erro";

const CHAVE_LS = "roteirizador-notas:tracados";
const memoria = new Map<string, LatLng[]>();
let carregadoLS = false;

function lerLS() {
  if (carregadoLS) return;
  carregadoLS = true;
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE_LS) ?? "{}") as Record<
      string,
      [number, number][]
    >;
    for (const [k, v] of Object.entries(d))
      memoria.set(
        k,
        v.map(([lat, lng]) => ({ lat, lng })),
      );
  } catch {
    /* ignore */
  }
}

function gravarLS() {
  try {
    // guarda só os 60 traçados mais recentes para não estourar o armazenamento
    const entradas = [...memoria.entries()]
      .slice(-60)
      .map(([k, v]) => [k, v.map((p) => [+p.lat.toFixed(5), +p.lng.toFixed(5)])]);
    localStorage.setItem(CHAVE_LS, JSON.stringify(Object.fromEntries(entradas)));
  } catch {
    /* armazenamento cheio ou bloqueado */
  }
}

/**
 * Traçado pelas ruas de cada rota, quando o provedor de viagem é ORS ou OSRM.
 * Busca no servidor só o que não está em cache; se falhar, o mapa continua em linha reta.
 */
export function useTracados(paradasPorId: Map<string, Parada>): {
  tracados: Map<string, TracadoEquipe>;
  status: StatusTracado;
  erro: string | null;
} {
  const equipes = useAppStore((s) => s.equipes);
  const rotas = useAppStore((s) => s.rotas);
  const provedor = useAppStore((s) => s.cfg.provedorViagem) ?? "linha_reta";
  const retornar = useAppStore((s) => s.cfg.retornarBase);
  const [versao, setVersao] = useState(0);
  const [status, setStatus] = useState<StatusTracado>("linha_reta");
  const [erro, setErro] = useState<string | null>(null);

  // Sequência de pontos de cada equipe (base → paradas → base, se configurado).
  const pedidos = useMemo(() => {
    const lista: { equipeId: string; pontos: LatLng[]; paradas: LatLng[]; chave: string }[] = [];
    if (provedor === "linha_reta") return lista;
    for (const e of equipes) {
      const ps = (rotas[e.id] ?? [])
        .map((id) => paradasPorId.get(id))
        .filter((p): p is Parada => !!p);
      if (!ps.length) continue;
      const pontos: LatLng[] = [
        e.base,
        ...ps.map((p) => ({ lat: p.lat, lng: p.lng })),
        ...(retornar ? [e.base] : []),
      ];
      lista.push({
        equipeId: e.id,
        pontos,
        paradas: pontos,
        chave: chaveTracado(provedor, pontos),
      });
    }
    return lista;
  }, [equipes, rotas, paradasPorId, provedor, retornar]);

  useEffect(() => {
    if (provedor === "linha_reta") {
      setStatus("linha_reta");
      return;
    }
    lerLS();
    const faltam = pedidos.filter((p) => !memoria.has(p.chave));
    if (!faltam.length) {
      setStatus(pedidos.length ? "ruas" : "linha_reta");
      return;
    }
    let cancelado = false;
    setStatus("carregando");
    const t = setTimeout(async () => {
      try {
        for (const p of faltam) {
          if (cancelado) return;
          const g = await tracadoRotaFn({ data: { provedor, pontos: p.pontos } });
          memoria.set(p.chave, g);
          setVersao((v) => v + 1);
        }
        gravarLS();
        if (!cancelado) {
          setStatus("ruas");
          setErro(null);
        }
      } catch (e) {
        if (!cancelado) {
          setStatus("erro");
          setErro(e instanceof Error ? e.message : String(e));
        }
      }
    }, 400); // espera o usuário parar de arrastar/reordenar
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [pedidos, provedor]);

  const tracados = useMemo(() => {
    const m = new Map<string, TracadoEquipe>();
    for (const p of pedidos) {
      const g = memoria.get(p.chave);
      if (g) m.set(p.equipeId, { trechos: dividirEmTrechos(g, p.paradas), comRetorno: retornar });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidos, versao, retornar]);

  return { tracados, status, erro };
}
