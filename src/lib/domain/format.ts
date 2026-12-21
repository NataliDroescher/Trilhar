export const fmtKm = (km: number) =>
  `${km.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

export function fmtDuracao(min: number): string {
  const total = Math.round(min);
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

export const fmtData = (d: Date | null | undefined) => (d ? d.toLocaleDateString("pt-BR") : "—");

export function fmtDataIso(iso: string): string {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "AAAA-MM-DD" → "seg 22/12". */
export function fmtDiaCurto(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DIAS_SEMANA[dow]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

export function amanhaIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function classePrioridade(p: number): "p1" | "p2" | "p3" | "p4" {
  if (p <= 1) return "p1";
  if (p === 2) return "p2";
  if (p === 3) return "p3";
  return "p4";
}

export const ROTULO_PRIORIDADE: Record<string, string> = {
  p1: "Prioridade 1",
  p2: "Prioridade 2",
  p3: "Prioridade 3",
  p4: "Prioridade 4+",
};

export const corEquipe = (cor: number) => `var(--team-${((cor - 1) % 8) + 1})`;

/** Resolve um token CSS para cor real (o Leaflet desenha SVG, que não entende var()). */
export function resolverCor(cssVar: string): string {
  if (typeof window === "undefined") return "#333";
  const m = /var\((--[^)]+)\)/.exec(cssVar);
  if (!m) return cssVar;
  const el = document.createElement("span");
  el.style.color = cssVar;
  document.body.appendChild(el);
  const cor = getComputedStyle(el).color;
  el.remove();
  return cor || "#333";
}

export function minParaHoraSafe(min: number): string {
  const total = Math.round(min);
  const dias = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}${dias ? ` (+${dias}d)` : ""}`;
}
