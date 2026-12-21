import { useEffect, useMemo, useState } from "react";
import type { LatLng, Parada } from "@/lib/domain/types";
import { poligonosEvitar } from "@/lib/travel/ajustes";
import { dataLocal } from "@/lib/travel/cliente";
import { chaveTracado, dividirEmTrechos, resumoAreas } from "@/lib/travel/tracado";
import { tracadoRotaFn } from "@/lib/travel/viagem.functions";
import { provedorEfetivo, useAppStore } from "@/store/useAppStore";

export interface TracadoEquipe {
  /** Um trecho (lista de coordenadas pelas ruas) por perna: base→1ª parada, 1ª→2ª, … */
  trechos: LatLng[][];
  /** Último trecho é a volta à base. */
  comRetorno: boolean;
}

export type StatusTracado = "linha_reta" | "carregando" | "ruas" | "erro";

const CHAVE_LS = "roteirizador-notas:tracados";
const memoria = new Map<string, LatLng[]>();
/**
 * Falhas por sequência. Evita repetir o mesmo erro em cada renderização e gastar cota, mas
 * expira: com a rede oscilando, uma falha momentânea não deixa a rota em linha reta para sempre.
 */
const falhas = new Map<string, { msg: string; em: number }>();
const ESPERA_NOVA_TENTATIVA_MS = 60_000;
const falhou = (chave: string) => {
  const f = falhas.get(chave);
  if (f && Date.now() - f.em > ESPERA_NOVA_TENTATIVA_MS) falhas.delete(chave);
  return falhas.has(chave);
};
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
 * Traçado de uma sequência de pontos, usando o mesmo cache do mapa (memória + navegador).
 * Usado na conferência de cruzamentos pelas ruas logo depois de programar: o que ela busca o
 * mapa já encontra pronto. null = o provedor falhou (o mapa fica em linha reta).
 */
export async function buscarTracadoCacheado(
  provedor: "ors" | "osrm",
  pontos: LatLng[],
): Promise<LatLng[] | null> {
  lerLS();
  const chave = chaveTracado(provedor, pontos);
  const pronto = memoria.get(chave);
  if (pronto) return pronto;
  if (falhou(chave)) return null;
  try {
    const g = await tracadoRotaFn({ data: { provedor, pontos } });
    memoria.set(chave, g);
    gravarLS();
    return g;
  } catch (e) {
    falhas.set(chave, { msg: e instanceof Error ? e.message : String(e), em: Date.now() });
    return null;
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
  const provedor = useAppStore(provedorEfetivo);
  const retornar = useAppStore((s) => s.cfg.retornarBase);
  const bloqueios = useAppStore((s) => s.ajustesViagem.bloqueios);
  const data = useAppStore((s) => s.programacao.data);
  // Vias fechadas do dia: o traçado contorna de verdade (ORS com áreas a evitar).
  const evitar = useMemo(
    () => poligonosEvitar(bloqueios, dataLocal(data)).slice(0, 200),
    [bloqueios, data],
  );
  const sufixo = useMemo(() => {
    const r = resumoAreas(evitar);
    return r ? `|evitar:${r}` : "";
  }, [evitar]);
  const [versao, setVersao] = useState(0);
  const [novaTentativa, setNovaTentativa] = useState(0);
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
        chave: chaveTracado(provedor, pontos) + sufixo,
      });
    }
    return lista;
  }, [equipes, rotas, paradasPorId, provedor, retornar, sufixo]);

  useEffect(() => {
    if (provedor === "linha_reta") {
      setStatus("linha_reta");
      return;
    }
    lerLS();
    const nomes = new Map(useAppStore.getState().equipes.map((e) => [e.id, e.nome]));
    // Resume o resultado: rotas pelas ruas, e quais equipes ficaram em linha reta (com o motivo).
    const concluir = () => {
      const comFalha = pedidos.filter((p) => falhou(p.chave));
      const ok = pedidos.filter((p) => memoria.has(p.chave));
      setStatus(ok.length ? "ruas" : comFalha.length ? "erro" : "linha_reta");
      setErro(
        comFalha.length
          ? comFalha
              .map((p) => `${nomes.get(p.equipeId) ?? p.equipeId}: ${falhas.get(p.chave)?.msg}`)
              .join("\n")
          : null,
      );
      return comFalha.length;
    };
    // Rotas que falharam são tentadas de novo depois da espera.
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const agendarNovaTentativa = (n: number) => {
      if (n)
        relogio = setTimeout(() => setNovaTentativa((v) => v + 1), ESPERA_NOVA_TENTATIVA_MS + 500);
    };
    const faltam = pedidos.filter((p) => !memoria.has(p.chave) && !falhou(p.chave));
    if (!faltam.length) {
      agendarNovaTentativa(concluir());
      return () => clearTimeout(relogio);
    }
    let cancelado = false;
    setStatus("carregando");
    const t = setTimeout(async () => {
      // Uma equipe com problema não impede o traçado das demais.
      for (const p of faltam) {
        if (cancelado) return;
        try {
          const g = await tracadoRotaFn({
            data: { provedor, pontos: p.pontos, ...(evitar.length ? { evitar } : {}) },
          });
          memoria.set(p.chave, g);
          setVersao((v) => v + 1);
        } catch (e) {
          if (cancelado) return;
          falhas.set(p.chave, { msg: e instanceof Error ? e.message : String(e), em: Date.now() });
        }
      }
      gravarLS();
      if (!cancelado) agendarNovaTentativa(concluir());
    }, 400); // espera o usuário parar de arrastar/reordenar
    return () => {
      cancelado = true;
      clearTimeout(t);
      clearTimeout(relogio);
    };
    // evitar muda junto com `pedidos` (o sufixo entra na chave)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidos, provedor, novaTentativa]);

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
