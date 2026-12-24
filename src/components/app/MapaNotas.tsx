import { useEffect, useMemo, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import {
  CloudRain,
  Layers,
  Maximize2,
  MousePointer2,
  Pentagon,
  Shapes,
  SquareDashed,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Equipe, Parada } from "@/lib/domain/types";
import { classePrioridade, corEquipe, fmtData, fmtDuracao, resolverCor } from "@/lib/domain/format";
import { useAtribuicoes, useParadasPorId } from "@/hooks/useRoteiro";
import { useEquipesVisiveis } from "@/hooks/useEquipesVisiveis";
import { useTracados } from "@/hooks/useTracados";
import { BannerPrevia, BarraSelecao, PreviaRegiaoDialog } from "./AcoesRegiao";
import { useAppStore } from "@/store/useAppStore";
import { useParadasFiltradas } from "@/hooks/useParadasFiltradas";
import { haversineKm } from "@/lib/routing/distance";
import { horaParaMin } from "@/lib/routing/metrics";
import { areasDeChuva, faixaHoras, type NivelChuva } from "@/lib/weather/areasChuva";
import type { Area } from "@/lib/travel/geometria";
import { envoltoriaConvexa, projecaoPara } from "@/lib/geometria/plano";
import { analisarRuas, type TrechoCompartilhado } from "@/lib/scheduling/cruzamentoRuas";
import { detectarConflitos } from "@/lib/scheduling/semCruzamento";
import { cn } from "@/lib/utils";

/** Cores das áreas de chuva: azul mais escuro = mais chuva; tempestade em roxo escuro. */
const ESTILO_CHUVA: Record<NivelChuva, { cor: string; preenchimento: number; rotulo: string }> = {
  fraca: { cor: "#60a5fa", preenchimento: 0.14, rotulo: "Chuva fraca" },
  moderada: { cor: "#2563eb", preenchimento: 0.2, rotulo: "Chuva moderada" },
  forte: { cor: "#1e3a8a", preenchimento: 0.28, rotulo: "Chuva forte" },
  tempestade: { cor: "#4c1d95", preenchimento: 0.3, rotulo: "Tempestade" },
};
const fmtMm = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

type Modo = "nenhum" | "retangulo" | "poligono";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

function htmlPopup(p: Parada, equipe: Equipe | undefined, ordem: number | undefined) {
  const notas = p.notas
    .map(
      (n) => `<div class="popup-nota py-1.5">
        <div style="display:flex;justify-content:space-between;gap:8px"><b class="tabular">${esc(n.id)}</b>
        <span class="tabular" style="color:var(--color-muted-foreground)">P${n.prioridade} · ${fmtDuracao(n.tempoMin)}</span></div>
        <div>${esc(n.tipoServico)}</div>
        <div style="color:var(--color-muted-foreground);font-size:11px">Aberta em ${fmtData(n.dataAbertura)}</div>
      </div>`,
    )
    .join("");
  const eq = equipe
    ? `<div style="margin-top:8px;display:flex;align-items:center;gap:6px"><span style="width:10px;height:10px;border-radius:3px;background:${corEquipe(equipe.cor)}"></span><b>${esc(equipe.nome)}</b>${ordem ? ` · parada ${ordem}` : ""}</div>`
    : `<div style="margin-top:8px;color:var(--color-muted-foreground)">Sem equipe atribuída</div>`;
  return `<div style="min-width:220px;max-width:280px">
    <div style="font:700 13px var(--font-display)">${esc(p.id)} <span style="font-weight:500;color:var(--color-muted-foreground)">${esc(p.descricao)}</span></div>
    <div style="color:var(--color-muted-foreground);margin:2px 0 6px">${esc(p.endereco || "Endereço não informado")}</div>
    <div style="display:flex;gap:10px;font-size:11.5px;margin-bottom:4px"><span>Prioridade <b>${p.prioridade}</b></span><span>Tempo <b>${fmtDuracao(p.tempoMin)}</b></span><span>Notas <b>${p.notas.length}</b></span></div>
    ${notas}${eq}
    <button data-acao="selecionar" data-id="${esc(p.id)}" style="margin-top:10px;width:100%;padding:6px 8px;border-radius:6px;background:var(--color-primary);color:var(--color-primary-foreground);font-weight:600;font-size:12px">Selecionar / desmarcar</button>
  </div>`;
}

function pontoNoPoligono(pt: { lat: number; lng: number }, poly: { lat: number; lng: number }[]) {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.lng,
      yi = poly[i]!.lat,
      xj = poly[j]!.lng,
      yj = poly[j]!.lat;
    if (yi > pt.lat !== yj > pt.lat && pt.lng < ((xj - xi) * (pt.lat - yi)) / (yj - yi) + xi)
      dentro = !dentro;
  }
  return dentro;
}

export default function MapaNotas() {
  const container = useRef<HTMLDivElement>(null);
  const LRef = useRef<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const pontosRef = useRef<Leaflet.FeatureGroup | null>(null);
  const rotasRef = useRef<Leaflet.LayerGroup | null>(null);
  const areasRef = useRef<Leaflet.LayerGroup | null>(null);
  const regioesRef = useRef<Leaflet.LayerGroup | null>(null);
  const chuvaRef = useRef<Leaflet.LayerGroup | null>(null);
  const conflitosRef = useRef<Leaflet.LayerGroup | null>(null);
  const marcadores = useRef(new Map<string, Leaflet.Marker>());
  const ajustouRef = useRef<unknown>(null);
  const ajustouEm = useRef(0);
  const ajustarRef = useRef<() => void>(() => {});
  const [pronto, setPronto] = useState(false);
  const [modo, setModo] = useState<Modo>("nenhum");
  const [agrupar, setAgrupar] = useState(true);
  const [mostrarRegioes, setMostrarRegioes] = useState(false);
  const [mostrarChuva, setMostrarChuva] = useState(true);
  const previsao = useAppStore((s) => s.previsaoClima);
  const diaProgramado = useAppStore((s) => s.programacao.data);
  const [tema, setTema] = useState(0);

  const paradas = useParadasFiltradas();
  const atrib = useAtribuicoes();
  const paradasPorId = useParadasPorId();
  const { tracados, status: statusTracado, erro: erroTracado } = useTracados(paradasPorId);
  const selecao = useAppStore((s) => s.selecao);
  const equipes = useAppStore((s) => s.equipes);
  const rotas = useAppStore((s) => s.rotas);
  const cfg = useAppStore((s) => s.cfg);
  const dataset = useAppStore((s) => s.dataset);
  const foco = useAppStore((s) => s.foco);
  const ajustesViagem = useAppStore((s) => s.ajustesViagem);
  const desenho = useAppStore((s) => s.desenhoArea);
  const previa = useAppStore((s) => s.previa);
  /** Equipes visíveis (menu Equipes; só visualização). null = todas. */
  const filtro = useEquipesVisiveis();
  const selSet = useMemo(() => new Set(selecao), [selecao]);
  const equipesPorId = useMemo(() => new Map(equipes.map((e) => [e.id, e])), [equipes]);
  const paradasRef = useRef(paradas);
  paradasRef.current = paradas;

  // Inicialização do mapa
  useEffect(() => {
    let cancelado = false;
    (async () => {
      const L = (await import("leaflet")).default;
      (window as unknown as { L: typeof Leaflet }).L = L;
      await import("leaflet.markercluster");
      if (cancelado || !container.current) return;
      LRef.current = L;
      const map = L.map(container.current, {
        zoomControl: false,
        preferCanvas: false,
        boxZoom: false,
      }).setView([-30.0346, -51.2177], 12);
      L.control.zoom({ position: "bottomright" }).addTo(map);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      areasRef.current = L.layerGroup().addTo(map);
      chuvaRef.current = L.layerGroup().addTo(map);
      regioesRef.current = L.layerGroup().addTo(map);
      rotasRef.current = L.layerGroup().addTo(map);
      conflitosRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      map.getContainer().addEventListener("click", (ev) => {
        const alvo = (ev.target as HTMLElement).closest<HTMLElement>("[data-acao='selecionar']");
        const idAlvo = alvo?.dataset["id"];
        if (idAlvo) {
          useAppStore.getState().alternarSelecao(idAlvo);
          map.closePopup();
        }
      });
      setPronto(true);
    })();
    const obs = new MutationObserver(() => setTema((t) => t + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      cancelado = true;
      obs.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // Marcadores
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    if (!pronto || !L || !map) return;
    pontosRef.current?.remove();
    const grupo: Leaflet.FeatureGroup = agrupar
      ? L.markerClusterGroup({
          showCoverageOnHover: false,
          maxClusterRadius: 45,
          disableClusteringAtZoom: 16,
          spiderfyOnMaxZoom: true,
          iconCreateFunction: (cluster) => {
            const filhos = cluster.getAllChildMarkers();
            const melhor = Math.min(
              ...filhos.map((m) => (m.options as { prioridade?: number }).prioridade ?? 9),
            );
            const n = cluster.getChildCount();
            const tam = n < 10 ? 34 : n < 50 ? 40 : 46;
            return L.divIcon({
              html: `<div class="cluster-pin" style="width:${tam}px;height:${tam}px;--cluster-ring:var(--priority-${Math.min(4, melhor)})">${n}</div>`,
              className: "",
              iconSize: [tam, tam],
            });
          },
        })
      : L.featureGroup();
    marcadores.current.clear();
    for (const p of paradas) {
      const a = atrib.get(p.id);
      const eq = a ? equipesPorId.get(a.equipeId) : undefined;
      const classes = [
        "pin",
        classePrioridade(p.prioridade),
        eq ? "atribuido" : "",
        selSet.has(p.id) ? "selecionado" : "",
      ].join(" ");
      const conteudo = a ? `<span class="pin-ordem">${a.ordem}</span>` : "";
      const contagem = p.notas.length > 1 ? `<span class="pin-count">${p.notas.length}</span>` : "";
      const tam = eq ? 30 : 26;
      const icon = L.divIcon({
        html: `<div class="${classes}" style="${eq ? `--pin-team:${corEquipe(eq.cor)}` : ""}">${conteudo}${contagem}</div>`,
        className: "",
        iconSize: [tam, tam],
        iconAnchor: [tam / 2, tam / 2],
        popupAnchor: [0, -tam / 2],
      });
      const m = L.marker([p.lat, p.lng], {
        icon,
        prioridade: p.prioridade,
        keyboard: false,
      } as Leaflet.MarkerOptions);
      m.on("click", (ev: Leaflet.LeafletMouseEvent) => {
        const oe = ev.originalEvent;
        if (oe.ctrlKey || oe.shiftKey || oe.metaKey) {
          useAppStore.getState().alternarSelecao(p.id);
          return;
        }
        useAppStore.getState().setDetalhe({ tipo: "nota", id: p.id });
        const at = atrib.get(p.id);
        L.popup({ maxWidth: 300 })
          .setLatLng([p.lat, p.lng])
          .setContent(htmlPopup(p, at ? equipesPorId.get(at.equipeId) : undefined, at?.ordem))
          .openOn(map);
      });
      marcadores.current.set(p.id, m);
      grupo.addLayer(m);
    }
    for (const n of dataset?.executadas ?? []) {
      if (n.lat == null || n.lng == null) continue;
      const icon = L.divIcon({
        html: `<div class="pin executada" title="Nota executada">✓</div>`,
        className: "",
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      grupo.addLayer(
        L.marker([n.lat, n.lng], { icon, prioridade: 9, keyboard: false } as Leaflet.MarkerOptions),
      );
    }
    grupo.addTo(map);
    pontosRef.current = grupo;
    if (ajustouRef.current !== dataset && paradas.length) {
      ajustouRef.current = dataset;
      ajustouEm.current = Date.now();
      map.fitBounds(
        L.latLngBounds(paradas.map((p) => [p.lat, p.lng] as [number, number])).pad(0.08),
      );
    }
  }, [pronto, paradas, atrib, selSet, equipesPorId, agrupar, dataset]);

  // Rotas e bases
  useEffect(() => {
    const L = LRef.current;
    const camada = rotasRef.current;
    if (!pronto || !L || !camada) return;
    camada.clearLayers();
    const porId = paradasPorId;
    for (const e of equipes) {
      if (filtro && !filtro.has(e.id)) continue;
      const cor = resolverCor(corEquipe(e.cor));
      const ids = rotas[e.id] ?? [];
      if (!e.ativa && !ids.length) continue;
      const pts = ids.map((id) => porId.get(id)).filter((p): p is Parada => !!p);
      const seta = (a: [number, number], b: [number, number]) => {
        const angulo = (Math.atan2(a[0] - b[0], b[1] - a[1]) * 180) / Math.PI;
        L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], {
          interactive: false,
          icon: L.divIcon({
            html: `<span class="rota-seta" style="--arrow-color:${cor};transform:rotate(${angulo}deg)">➤</span>`,
            className: "",
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          }),
        }).addTo(camada);
      };
      const solida = {
        color: cor,
        weight: 4,
        opacity: 1,
        lineJoin: "round" as const,
        className: "rota-equipe",
      };
      const tracejada = {
        color: cor,
        weight: 3,
        opacity: 0.9,
        dashArray: "6 8",
        className: "rota-equipe",
      };
      // Clicar na rota ou na base abre a equipe no painel de detalhes.
      const abrirEquipe = () => {
        if (!container.current?.closest(".modo-desenho"))
          useAppStore.getState().setDetalhe({ tipo: "equipe", id: e.id });
      };
      const tr = tracados.get(e.id);
      if (pts.length && tr && tr.trechos.length) {
        // Traçado pelas ruas (ORS/OSRM): um trecho por perna; seta no meio de cada trecho.
        tr.trechos.forEach((trecho, k) => {
          const linha = trecho.map((x) => [x.lat, x.lng] as [number, number]);
          const retorno = tr.comRetorno && k === tr.trechos.length - 1;
          L.polyline(linha, retorno ? tracejada : solida)
            .on("click", abrirEquipe)
            .addTo(camada);
          const m = Math.floor(linha.length / 2);
          if (linha.length >= 2)
            seta(linha[Math.max(0, m - 1)]!, linha[Math.min(linha.length - 1, m)]!);
        });
      } else if (pts.length) {
        // Linha reta entre as paradas (provedor "linha reta" ou traçado ainda não disponível).
        const linha: [number, number][] = [
          [e.base.lat, e.base.lng],
          ...pts.map((p) => [p.lat, p.lng] as [number, number]),
        ];
        L.polyline(linha, solida).on("click", abrirEquipe).addTo(camada);
        for (let i = 0; i < linha.length - 1; i++) seta(linha[i]!, linha[i + 1]!);
        if (cfg.retornarBase) {
          const u = pts[pts.length - 1]!;
          seta([u.lat, u.lng], [e.base.lat, e.base.lng]);
          L.polyline(
            [
              [u.lat, u.lng],
              [e.base.lat, e.base.lng],
            ],
            tracejada,
          ).addTo(camada);
        }
      }
      L.marker([e.base.lat, e.base.lng], {
        icon: L.divIcon({
          html: `<div class="pin-base" style="--pin-team:${corEquipe(e.cor)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg></div>`,
          className: "",
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
        zIndexOffset: 1000,
        bubblingMouseEvents: true,
      })
        .bindTooltip(`Base · ${e.nome}`, { direction: "top", offset: [0, -14] })
        .on("click", abrirEquipe)
        .addTo(camada);
    }
  }, [pronto, equipes, rotas, paradasPorId, tracados, cfg.retornarBase, tema, filtro]);

  // Ao escolher equipes no menu, enquadra as rotas delas.
  const chaveFiltro = filtro ? [...filtro].sort().join("|") : "";
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    if (!pronto || !L || !map || !filtro) return;
    const pts = equipes
      .filter((e) => filtro.has(e.id))
      .flatMap((e) => [
        e.base,
        ...(rotas[e.id] ?? []).map((id) => paradasPorId.get(id)).filter((p): p is Parada => !!p),
      ]);
    if (!pts.length) return;
    map.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng] as [number, number])).pad(0.15));
    // só quando a escolha de equipes muda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, chaveFiltro]);

  // Rotas de equipes diferentes não podem se cruzar: confere o que está no mapa (inclusive
  // edições manuais). Pelas ruas quando há traçado; em linha reta para o resto.
  const cruzamentos = useMemo(() => {
    const ruas = statusTracado === "ruas" && tracados.size > 0;
    const linha = detectarConflitos({
      rotas,
      equipes,
      paradas: paradasPorId,
      retornar: cfg.retornarBase,
    }).conflitos.filter((c) => !ruas || c.equipes.some((eq) => !tracados.has(eq)));
    const r = ruas
      ? analisarRuas({ tracados, rotas, equipes })
      : { conflitos: [], compartilhados: [] as TrechoCompartilhado[] };
    return {
      conflitos: [...linha, ...r.conflitos].map((c) => ({
        equipes: c.equipes,
        nomes: c.nomes,
        visitas: c.visitas,
        ponto: c.ponto,
      })),
      compartilhados: r.compartilhados,
    };
  }, [rotas, equipes, paradasPorId, cfg.retornarBase, tracados, statusTracado]);

  // O cronograma, o painel de detalhes e a aprovação usam a mesma conferência do mapa, sempre com
  // todas as equipes: o menu Equipes só muda o que é desenhado.
  useEffect(() => {
    useAppStore.getState().setCruzamentos(cruzamentos.conflitos);
  }, [cruzamentos]);

  // Os painéis da tela mudam o espaço do mapa sem mudar a janela: avisa o Leaflet.
  useEffect(() => {
    const el = container.current;
    if (!pronto || !el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(() => {
      const map = mapRef.current;
      if (!map || !el.clientWidth || !el.clientHeight) return;
      map.invalidateSize({ pan: false });
      // Os painéis abrem logo depois de carregar os dados: enquadra de novo no espaço que sobrou.
      if (Date.now() - ajustouEm.current < 1500) ajustarRef.current();
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [pronto]);

  const conflitosVisiveis = useMemo(
    () => cruzamentos.conflitos.filter((c) => !filtro || c.equipes.some((eq) => filtro.has(eq))),
    [cruzamentos, filtro],
  );

  // Pontos de conflito das equipes visíveis
  useEffect(() => {
    const L = LRef.current;
    const camada = conflitosRef.current;
    if (!pronto || !L || !camada) return;
    camada.clearLayers();
    for (const c of conflitosVisiveis)
      L.circleMarker([c.ponto.lat, c.ponto.lng], {
        radius: 11,
        color: "#dc2626",
        weight: 3,
        fillColor: "#dc2626",
        fillOpacity: 0.3,
      })
        .bindTooltip(
          `Conflito: ${esc(c.nomes[0])} × ${esc(c.nomes[1])} se cruzam<br>Notas ${esc(c.visitas.join(", "))}`,
          { direction: "top" },
        )
        .addTo(camada);
  }, [pronto, conflitosVisiveis]);

  // Áreas com chuva prevista no horário de trabalho, onde há notas roteirizadas.
  const [relogio, setRelogio] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setRelogio(Date.now()), 5 * 60_000);
    return () => clearInterval(t);
  }, []);
  const chuva = useMemo(() => {
    const locais = Object.entries(rotas)
      .filter(([eq]) => !filtro || filtro.has(eq))
      .flatMap(([, ids]) => ids.map((id) => paradasPorId.get(id)))
      .filter((p): p is Parada => !!p);
    const inicioMin = horaParaMin(cfg.horaInicio);
    // Horário de trabalho: até o fim da maior jornada entre as equipes com rota.
    const jornadas = equipes.filter((e) => rotas[e.id]?.length).map((e) => e.jornadaHoras);
    const agora = new Date(relogio);
    const hoje = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
    return areasDeChuva({
      previsao,
      locais,
      inicioMin,
      fimMin: inicioMin + (jornadas.length ? Math.max(...jornadas) : 8) * 60,
      agoraMin: hoje === diaProgramado ? agora.getHours() * 60 + agora.getMinutes() : null,
    });
  }, [rotas, filtro, equipes, paradasPorId, previsao, cfg.horaInicio, relogio, diaProgramado]);

  useEffect(() => {
    const L = LRef.current;
    const camada = chuvaRef.current;
    if (!pronto || !L || !camada) return;
    camada.clearLayers();
    if (!mostrarChuva) return;
    for (const a of chuva) {
      const e = ESTILO_CHUVA[a.nivel];
      const linhas = [
        `<b>${a.chovendoAgora ? "Chovendo agora (previsão para esta hora)" : e.rotulo}</b>`,
        a.maxMmH > 0 ? `Até ${fmtMm(a.maxMmH)} mm/h ${faixaHoras(a.horas)}` : "",
        a.tempestade ? "Risco de tempestade com raios" : "",
        `${a.notas} nota(s) roteirizada(s) nesta área`,
      ].filter(Boolean);
      L.rectangle(a.limites, {
        color: a.chovendoAgora ? "#1e40af" : e.cor,
        weight: a.chovendoAgora ? 3 : 1,
        dashArray: a.tempestade ? "6 4" : undefined,
        fillColor: e.cor,
        fillOpacity: e.preenchimento,
      })
        .bindTooltip(linhas.join("<br>"), { sticky: true })
        .addTo(camada);
    }
  }, [pronto, chuva, mostrarChuva]);

  // Regiões das equipes (opcional): envoltória convexa da base + paradas de cada rota.
  // Regiões que não se sobrepõem = rotas que não se cruzam.
  useEffect(() => {
    const L = LRef.current;
    const camada = regioesRef.current;
    if (!pronto || !L || !camada) return;
    camada.clearLayers();
    if (!mostrarRegioes) return;
    const grupos = equipes
      .filter((e) => !filtro || filtro.has(e.id))
      .map((e) => ({
        e,
        pts: [
          e.base,
          ...(rotas[e.id] ?? []).map((id) => paradasPorId.get(id)).filter((p): p is Parada => !!p),
        ],
      }))
      .filter((g) => g.pts.length > 1);
    const proj = projecaoPara(grupos.flatMap((g) => g.pts));
    for (const { e, pts } of grupos) {
      const cor = resolverCor(corEquipe(e.cor));
      const casca = envoltoriaConvexa(pts.map((ll) => ({ ...proj(ll), ll }))).map(
        (x) => [x.ll.lat, x.ll.lng] as [number, number],
      );
      const estilo = {
        color: cor,
        weight: 1.5,
        dashArray: "5 5",
        fillColor: cor,
        fillOpacity: 0.14,
        interactive: false,
      };
      if (casca.length >= 3) L.polygon(casca, estilo).addTo(camada);
      else L.polyline(casca, { ...estilo, weight: 10, opacity: 0.25 }).addTo(camada);
    }
  }, [pronto, mostrarRegioes, equipes, rotas, paradasPorId, tema, filtro]);

  // Áreas cadastradas (bloqueios, lentidões, zonas de risco, multiplicadores regionais)
  useEffect(() => {
    const L = LRef.current;
    const camada = areasRef.current;
    if (!pronto || !L || !camada) return;
    camada.clearLayers();
    const desenhar = (area: Area | null, cor: string, rotulo: string, tracejado = false) => {
      if (!area || (area.tipo === "circulo" && area.raioKm <= 0)) return;
      const estilo = {
        color: cor,
        weight: 2,
        fillOpacity: 0.12,
        dashArray: tracejado ? "6 6" : undefined,
        interactive: true,
      };
      const forma =
        area.tipo === "circulo"
          ? L.circle([area.centro.lat, area.centro.lng], { ...estilo, radius: area.raioKm * 1000 })
          : area.tipo === "poligono"
            ? L.polygon(
                area.pontos.map((x) => [x.lat, x.lng] as [number, number]),
                estilo,
              )
            : L.polyline(
                area.pontos.map((x) => [x.lat, x.lng] as [number, number]),
                { ...estilo, weight: Math.max(4, area.larguraM / 15), opacity: 0.6 },
              );
      forma.bindTooltip(rotulo, { sticky: true }).addTo(camada);
    };
    for (const b of ajustesViagem.bloqueios)
      if (b.ativo)
        desenhar(
          b.area,
          b.tipo === "bloqueio" ? "#dc2626" : "#f59e0b",
          `${b.tipo === "bloqueio" ? "Bloqueio" : "Lentidão"}: ${b.descricao}`,
        );
    for (const z of ajustesViagem.zonasRisco)
      if (z.ativo)
        desenhar(z.area, "#7c3aed", `Zona de risco: ${z.nome} (+${z.penalidadeMin} min)`);
    for (const m of ajustesViagem.multiplicadores)
      if (m.ativo) desenhar(m.area, "#2563eb", `${m.nome} ×${m.fator}`, true);
  }, [pronto, ajustesViagem]);

  // Desenho de área para os cadastros de deslocamento
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    if (!L || !map || !desenho) return;
    const concluir = useAppStore.getState().concluirDesenho;
    map.doubleClickZoom.disable();
    const cor = "#dc2626";
    const pontos: Leaflet.LatLng[] = [];
    let forma: Leaflet.Circle | Leaflet.Polyline | null = null;
    const click = (e: Leaflet.LeafletMouseEvent) => {
      if (desenho.tipo === "circulo") {
        if (!pontos.length) {
          pontos.push(e.latlng);
          forma = L.circle(e.latlng, { radius: 1, color: cor, weight: 2, dashArray: "5 5" }).addTo(
            map,
          );
        } else {
          concluir({
            tipo: "circulo",
            centro: { lat: pontos[0]!.lat, lng: pontos[0]!.lng },
            raioKm: Math.max(0.05, haversineKm(pontos[0]!, e.latlng)),
          });
        }
        return;
      }
      pontos.push(e.latlng);
      if (!forma)
        forma = L.polyline(pontos, { color: cor, weight: 3, dashArray: "5 5" }).addTo(map);
      else (forma as Leaflet.Polyline).setLatLngs(pontos);
    };
    const move = (e: Leaflet.LeafletMouseEvent) => {
      if (desenho.tipo === "circulo" && pontos.length && forma)
        (forma as Leaflet.Circle).setRadius(haversineKm(pontos[0]!, e.latlng) * 1000);
      else if (pontos.length && forma)
        (forma as Leaflet.Polyline).setLatLngs([...pontos, e.latlng]);
    };
    const dbl = () => {
      // o duplo clique também dispara dois cliques: remove o ponto repetido
      while (
        pontos.length >= 2 &&
        pontos[pontos.length - 1]!.distanceTo(pontos[pontos.length - 2]!) < 1
      )
        pontos.pop();
      const pts = pontos.map((x) => ({ lat: x.lat, lng: x.lng }));
      if (desenho.tipo === "poligono" && pts.length >= 3)
        concluir({ tipo: "poligono", pontos: pts });
      if (desenho.tipo === "via" && pts.length >= 2)
        concluir({ tipo: "via", pontos: pts, larguraM: 60 });
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && concluir(null);
    map.on("click", click);
    map.on("mousemove", move);
    map.on("dblclick", dbl);
    window.addEventListener("keydown", tecla);
    return () => {
      map.off("click", click);
      map.off("mousemove", move);
      map.off("dblclick", dbl);
      window.removeEventListener("keydown", tecla);
      forma?.remove();
      map.doubleClickZoom.enable();
    };
  }, [desenho]);

  // Foco a partir da lista
  useEffect(() => {
    const map = mapRef.current;
    const L = LRef.current;
    if (!foco || !map || !L) return;
    const m = marcadores.current.get(foco.id);
    if (!m) return;
    const abrir = () =>
      m.fire("click", { originalEvent: new MouseEvent("click"), latlng: m.getLatLng() });
    const g = pontosRef.current as Leaflet.MarkerClusterGroup | null;
    if (g && "zoomToShowLayer" in g)
      g.zoomToShowLayer(m, () => {
        map.panTo(m.getLatLng());
        abrir();
      });
    else {
      map.setView(m.getLatLng(), Math.max(map.getZoom(), 15));
      abrir();
    }
  }, [foco]);

  // Desenho de retângulo / polígono
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    if (!L || !map || modo === "nenhum") return;
    map.dragging.disable();
    map.doubleClickZoom.disable();
    let forma: Leaflet.Rectangle | Leaflet.Polyline | null = null;
    let inicio: Leaflet.LatLng | null = null;
    const vertices: Leaflet.LatLng[] = [];
    const corSel = resolverCor("var(--signal)");

    const finalizar = (filtro: (p: Parada) => boolean) => {
      const ids = paradasRef.current.filter(filtro).map((p) => p.id);
      if (ids.length) useAppStore.getState().adicionarSelecao(ids);
      forma?.remove();
      setModo("nenhum");
    };

    const down = (e: Leaflet.LeafletMouseEvent) => {
      if (modo !== "retangulo") return;
      inicio = e.latlng;
      forma = L.rectangle(L.latLngBounds(e.latlng, e.latlng), {
        color: corSel,
        weight: 2,
        dashArray: "5 5",
        fillOpacity: 0.12,
      }).addTo(map);
    };
    const move = (e: Leaflet.LeafletMouseEvent) => {
      if (modo === "retangulo" && inicio && forma)
        (forma as Leaflet.Rectangle).setBounds(L.latLngBounds(inicio, e.latlng));
      if (modo === "poligono" && vertices.length && forma)
        (forma as Leaflet.Polyline).setLatLngs([...vertices, e.latlng]);
    };
    const up = () => {
      if (modo !== "retangulo" || !inicio || !forma) return;
      const b = (forma as Leaflet.Rectangle).getBounds();
      inicio = null;
      finalizar((p) => b.contains([p.lat, p.lng]));
    };
    const click = (e: Leaflet.LeafletMouseEvent) => {
      if (modo !== "poligono") return;
      vertices.push(e.latlng);
      if (!forma)
        forma = L.polyline(vertices, { color: corSel, weight: 2, dashArray: "5 5" }).addTo(map);
      else (forma as Leaflet.Polyline).setLatLngs(vertices);
    };
    const dbl = () => {
      if (modo !== "poligono" || vertices.length < 3) return;
      const poly = vertices.map((v) => ({ lat: v.lat, lng: v.lng }));
      finalizar((p) => pontoNoPoligono(p, poly));
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        forma?.remove();
        setModo("nenhum");
      }
    };
    map.on("mousedown", down);
    map.on("mousemove", move);
    map.on("mouseup", up);
    map.on("click", click);
    map.on("dblclick", dbl);
    window.addEventListener("keydown", tecla);
    return () => {
      map.off("mousedown", down);
      map.off("mousemove", move);
      map.off("mouseup", up);
      map.off("click", click);
      map.off("dblclick", dbl);
      window.removeEventListener("keydown", tecla);
      forma?.remove();
      map.dragging.enable();
      map.doubleClickZoom.enable();
    };
  }, [modo]);

  const ajustar = () => {
    const L = LRef.current;
    const map = mapRef.current;
    if (!L || !map || !paradas.length) return;
    map.fitBounds(L.latLngBounds(paradas.map((p) => [p.lat, p.lng] as [number, number])).pad(0.08));
  };
  ajustarRef.current = ajustar;

  const BotaoModo = ({
    m,
    icon: Icon,
    label,
  }: {
    m: Modo;
    icon: typeof Pentagon;
    label: string;
  }) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon"
          variant={modo === m ? "default" : "ghost"}
          className="h-8 w-8"
          aria-label={label}
          aria-pressed={modo === m}
          onClick={() => setModo(modo === m ? "nenhum" : m)}
        >
          <Icon className="h-4 w-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );

  return (
    <div
      className={cn(
        "mapa-root relative isolate z-0 h-full w-full",
        (modo !== "nenhum" || desenho) && "modo-desenho",
      )}
    >
      <div ref={container} className="absolute inset-0" />

      <div className="mapa-controle-escuro absolute right-3 top-3 z-[500] flex flex-col gap-1 rounded-lg border p-1 shadow-panel">
        <BotaoModo
          m="nenhum"
          icon={MousePointer2}
          label="Navegar (Ctrl/Shift + clique seleciona)"
        />
        <BotaoModo m="retangulo" icon={SquareDashed} label="Selecionar por retângulo" />
        <BotaoModo
          m="poligono"
          icon={Pentagon}
          label="Selecionar por polígono (duplo clique fecha)"
        />
        <div className="mx-1 my-0.5 h-px bg-border" />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant={agrupar ? "secondary" : "ghost"}
              className="h-8 w-8"
              aria-label="Agrupar marcadores"
              aria-pressed={agrupar}
              onClick={() => setAgrupar((v) => !v)}
            >
              <Layers className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">
            {agrupar ? "Desagrupar marcadores" : "Agrupar marcadores"}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant={mostrarChuva ? "secondary" : "ghost"}
              className="relative h-8 w-8"
              aria-label="Áreas de chuva"
              aria-pressed={mostrarChuva}
              onClick={() => setMostrarChuva((v) => !v)}
            >
              <CloudRain className="h-4 w-4" />
              {mostrarChuva && chuva.length > 0 && (
                <span className="tabular absolute -right-1 -top-1 rounded-full bg-[#2563eb] px-1 text-[9px] font-bold leading-[14px] text-white">
                  {chuva.length}
                </span>
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left" className="max-w-[240px]">
            {mostrarChuva ? "Ocultar" : "Mostrar"} áreas com chuva prevista no horário de trabalho
            {chuva.length ? ` (${chuva.length})` : " (nenhuma agora)"}. Azul claro = fraca, azul
            escuro = forte, roxo tracejado = tempestade, borda grossa = chovendo agora.
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant={mostrarRegioes ? "secondary" : "ghost"}
              className="h-8 w-8"
              aria-label="Regiões das equipes"
              aria-pressed={mostrarRegioes}
              onClick={() => setMostrarRegioes((v) => !v)}
            >
              <Shapes className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">
            {mostrarRegioes ? "Ocultar regiões das equipes" : "Mostrar regiões das equipes"}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label="Ajustar à tela"
              onClick={ajustar}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">Ajustar à tela</TooltipContent>
        </Tooltip>
      </div>

      {desenho && (
        <div className="absolute left-1/2 top-3 z-[510] flex -translate-x-1/2 items-center gap-3 rounded-full bg-header px-4 py-1.5 text-xs font-medium text-header-foreground shadow-float">
          {desenho.tipo === "circulo"
            ? "Clique no centro e depois na borda do círculo"
            : desenho.tipo === "poligono"
              ? "Clique para marcar os vértices · duplo clique fecha a área"
              : "Clique ao longo da via · duplo clique termina"}
          <button
            className="underline underline-offset-2"
            onClick={() => useAppStore.getState().concluirDesenho(null)}
          >
            Cancelar (Esc)
          </button>
        </div>
      )}

      {modo !== "nenhum" && (
        <div className="absolute left-1/2 top-3 z-[500] -translate-x-1/2 rounded-full bg-header px-4 py-1.5 text-xs font-medium text-header-foreground shadow-float">
          {modo === "retangulo"
            ? "Arraste para desenhar o retângulo · Esc cancela"
            : "Clique para marcar os vértices · duplo clique fecha · Esc cancela"}
        </div>
      )}

      {Object.values(rotas).some((r) => r.length) && (
        <div
          className="mapa-controle-escuro absolute bottom-6 right-14 z-[500] max-w-[calc(100%-19rem)] rounded-lg border px-2.5 py-1.5 text-[11px] shadow-panel"
          title={erroTracado ?? undefined}
        >
          {statusTracado === "carregando"
            ? "Traçando rotas pelas ruas…"
            : statusTracado === "ruas"
              ? erroTracado
                ? `Rotas pelas ruas · ${erroTracado.split("\n").length} equipe(s) em linha reta (passe o mouse)`
                : "Rotas pelas ruas · © OpenStreetMap contributors"
              : statusTracado === "erro"
                ? "Traçado pelas ruas indisponível (linha reta) · passe o mouse para ver o motivo"
                : "Linha reta · para seguir as ruas, escolha OpenRouteService em Cadastros → Deslocamento"}
        </div>
      )}

      {(conflitosVisiveis.length > 0 || cruzamentos.compartilhados.length > 0) && (
        <AvisoCruzamentos
          conflitos={conflitosVisiveis}
          compartilhados={cruzamentos.compartilhados}
          abaixo={!!previa}
          irPara={(p) => mapRef.current?.flyTo([p.lat, p.lng], 15)}
        />
      )}

      <BarraSelecao />
      <PreviaRegiaoDialog />
      {!desenho && modo === "nenhum" && <BannerPrevia />}

      <Legenda />
    </div>
  );
}

/** Aviso de conflito: rotas de equipes diferentes que se cruzam (programação "com conflito"). */
function AvisoCruzamentos({
  conflitos,
  compartilhados,
  abaixo,
  irPara,
}: {
  conflitos: { nomes: [string, string]; visitas: string[]; ponto: { lat: number; lng: number } }[];
  compartilhados: TrechoCompartilhado[];
  abaixo: boolean;
  irPara: (p: { lat: number; lng: number }) => void;
}) {
  const fmt = (km: number) => km.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return (
    <div
      role={conflitos.length ? "alert" : "status"}
      className={cn(
        "mapa-controle-escuro absolute left-3 z-[515] w-[min(340px,calc(100%-5rem))] rounded-lg border p-2.5 text-xs shadow-float",
        abaixo ? "top-16" : "top-3",
        conflitos.length ? "border-destructive" : "border-border",
      )}
    >
      {conflitos.length > 0 && (
        <>
          <div className="flex items-center gap-1.5 font-semibold text-destructive">
            <TriangleAlert className="h-4 w-4 shrink-0" />
            Programação com conflito · {conflitos.length} cruzamento(s)
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Rotas de equipes diferentes se cruzam. Clique para ver no mapa.
          </p>
          <ul className="mt-1.5 max-h-36 space-y-1 overflow-y-auto">
            {conflitos.map((c, i) => (
              <li key={i}>
                <button
                  className="w-full rounded px-1.5 py-1 text-left hover:bg-muted"
                  onClick={() => irPara(c.ponto)}
                >
                  <b>
                    {c.nomes[0]} × {c.nomes[1]}
                  </b>{" "}
                  <span className="text-muted-foreground">· notas {c.visitas.join(", ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {compartilhados.length > 0 && (
        <div
          className={cn(
            "text-[11px] text-muted-foreground",
            conflitos.length > 0 && "mt-1.5 border-t pt-1.5",
          )}
          title={compartilhados
            .map((c) => `${c.nomes[0]} × ${c.nomes[1]}: ${fmt(c.km)} km`)
            .join("\n")}
        >
          {compartilhados.length} trecho(s) de rua compartilhado(s) entre equipes (permitido, sem
          cruzar) · passe o mouse
        </div>
      )}
    </div>
  );
}

/** Legenda do mapa: só as cores das prioridades. */
function Legenda() {
  const [aberta, setAberta] = useState(false);
  useEffect(() => setAberta(window.innerWidth >= 768), []);
  if (!aberta)
    return (
      <button
        className="mapa-controle-escuro absolute bottom-3 left-3 z-[500] flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold shadow-panel"
        onClick={() => setAberta(true)}
      >
        <span className="flex -space-x-1">
          <span className="h-3 w-3 rounded-full bg-p1 ring-2 ring-card" />
          <span className="h-3 w-3 rounded-full bg-p2 ring-2 ring-card" />
          <span className="h-3 w-3 rounded-full bg-p3 ring-2 ring-card" />
          <span className="h-3 w-3 rounded-full bg-p4 ring-2 ring-card" />
        </span>
        Legenda
      </button>
    );
  const itens = [
    { c: "bg-p1", t: "Prioridade 1" },
    { c: "bg-p2", t: "Prioridade 2" },
    { c: "bg-p3", t: "Prioridade 3" },
    { c: "bg-p4", t: "Demais" },
  ];
  return (
    <div className="mapa-controle-escuro absolute bottom-3 left-3 z-[500] max-w-[260px] rounded-lg border p-3 text-xs shadow-panel backdrop-blur">
      <button
        className="mb-1.5 flex w-full items-center justify-between font-display text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
        onClick={() => setAberta(false)}
        aria-label="Recolher legenda"
      >
        Legenda <span aria-hidden>–</span>
      </button>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {itens.map((i) => (
          <div key={i.t} className="flex items-center gap-1.5">
            <span className={cn("h-3 w-3 rounded-full ring-2 ring-card", i.c)} />
            {i.t}
          </div>
        ))}
      </div>
    </div>
  );
}
