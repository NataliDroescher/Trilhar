import { useMemo } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { corEquipe, fmtDuracao, fmtKm } from "@/lib/domain/format";
import type { Equipe, Parada } from "@/lib/domain/types";
import { metricasDaRota } from "@/lib/scheduling/metricas";
import { perfilPorId } from "@/lib/scheduling/perfis";
import { useContextoMotor, useParadas } from "@/hooks/useRoteiro";
import { useAppStore, type OpcaoRoteirizacao } from "@/store/useAppStore";
import { cn } from "@/lib/utils";

interface Resumo {
  equipesComNota: number;
  notas: number;
  notasFora: number;
  p1Fora: number;
  km: number;
  trajeto: number;
  porEquipe: Map<string, { notas: number; km: number }>;
  linhas: { equipe: Equipe; paradas: Parada[] }[];
}

/** As duas opções geradas pelo otimizador, lado a lado, para escolher qual fica na tela. */
export function CompararDialog({
  aberto,
  onOpenChange,
}: {
  aberto: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      {aberto && <Conteudo fechar={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function Conteudo({ fechar }: { fechar: () => void }) {
  const rotas = useAppStore((s) => s.rotas);
  const naoAtendidas = useAppStore((s) => s.naoAtendidas);
  const criterio = useAppStore((s) => s.criterioAtivo);
  const alternativa = useAppStore((s) => s.opcaoAlternativa);
  const alternar = useAppStore((s) => s.alternarComparacao);
  const equipes = useAppStore((s) => s.equipes);
  const paradas = useParadas();
  const ctx = useContextoMotor();

  const resumir = useMemo(() => {
    const porId = new Map(paradas.map((p) => [p.id, p]));
    return (o: OpcaoRoteirizacao): Resumo => {
      const linhas = equipes
        .map((equipe) => ({
          equipe,
          paradas: (o.rotas[equipe.id] ?? [])
            .map((id) => porId.get(id))
            .filter((p): p is Parada => !!p),
        }))
        .filter((l) => l.paradas.length);
      const dentro = new Set(linhas.flatMap((l) => l.paradas.map((p) => p.id)));
      const fora = paradas.filter((p) => !dentro.has(p.id));
      const r: Resumo = {
        equipesComNota: linhas.length,
        notas: 0,
        notasFora: fora.reduce((t, p) => t + p.notas.length, 0),
        p1Fora: fora.filter((p) => p.prioridade <= 1).length,
        km: 0,
        trajeto: 0,
        porEquipe: new Map(),
        linhas,
      };
      for (const l of linhas) {
        const m = metricasDaRota(l.equipe, l.paradas, ctx);
        r.notas += m.servicos;
        r.km += m.kmTotal;
        r.trajeto += m.deslocamentoMin;
        r.porEquipe.set(l.equipe.id, { notas: m.servicos, km: m.kmTotal });
      }
      return r;
    };
  }, [paradas, equipes, ctx]);

  const atual = useMemo(
    () => resumir({ rotas, naoAtendidas, criterio: criterio ?? "" }),
    [resumir, rotas, naoAtendidas, criterio],
  );
  const outra = useMemo(() => (alternativa ? resumir(alternativa) : null), [resumir, alternativa]);
  if (!alternativa || !outra || !criterio) return null;

  const nomeA = perfilPorId(criterio).nome;
  const nomeB = perfilPorId(alternativa.criterio).nome;
  const linhas: [string, string, string][] = [
    ["Notas programadas", String(atual.notas), String(outra.notas)],
    ["Notas sem equipe", String(atual.notasFora), String(outra.notasFora)],
    ["Equipamentos com P1 sem equipe", String(atual.p1Fora), String(outra.p1Fora)],
    ["Equipes com nota", String(atual.equipesComNota), String(outra.equipesComNota)],
    ["Distância total", fmtKm(atual.km), fmtKm(outra.km)],
    ["Tempo de trajeto", fmtDuracao(atual.trajeto), fmtDuracao(outra.trajeto)],
  ];
  const mudam = equipes.filter((e) => {
    const a = rotas[e.id] ?? [];
    const b = alternativa.rotas[e.id] ?? [];
    return a.length !== b.length || a.some((id, i) => id !== b[i]);
  });

  return (
    <DialogContent className="flex max-h-[92vh] max-w-5xl flex-col">
      <DialogHeader>
        <DialogTitle>Comparar programações</DialogTitle>
        <DialogDescription>
          Escolha qual opção fica na tela. Trocar não aprova: a programação só vale depois de
          Aprovar.
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-1">
        <div className="grid gap-3 md:grid-cols-2">
          <Opcao titulo={nomeA} emUso resumo={atual} todas={paradas}>
            <Button size="sm" variant="outline" disabled>
              <Check className="h-4 w-4" /> Na tela agora
            </Button>
          </Opcao>
          <Opcao titulo={nomeB} resumo={outra} todas={paradas}>
            <Button
              size="sm"
              onClick={() => {
                alternar();
                fechar();
              }}
            >
              Usar esta
            </Button>
          </Opcao>
        </div>
        <Tabela
          cabecalho={["Indicador", nomeA, nomeB]}
          linhas={linhas.map((l) => ({ id: l[0], celulas: l }))}
        />
        <div>
          <h3 className="mb-1.5 text-sm font-semibold">
            {mudam.length
              ? `${mudam.length} equipe(s) com roteiro diferente`
              : "Os roteiros são iguais nas duas opções"}
          </h3>
          {mudam.length > 0 && (
            <Tabela
              cabecalho={["Equipe", nomeA, nomeB]}
              linhas={mudam.map((e) => {
                const fmt = (r: Resumo) => {
                  const x = r.porEquipe.get(e.id);
                  return x ? `${x.notas} nota(s) · ${fmtKm(x.km)}` : "sem notas";
                };
                return { id: e.id, celulas: [e.nome, fmt(atual), fmt(outra)] };
              })}
            />
          )}
        </div>
      </div>
    </DialogContent>
  );
}

function Opcao({
  titulo,
  emUso,
  resumo,
  todas,
  children,
}: {
  titulo: string;
  emUso?: boolean;
  resumo: Resumo;
  todas: Parada[];
  children: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-lg border", emUso && "border-primary ring-1 ring-primary")}>
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <h3 className="text-sm font-semibold">{titulo}</h3>
        {children}
      </div>
      <MiniMapa titulo={titulo} resumo={resumo} todas={todas} />
    </section>
  );
}

const LARGURA = 440;
const ALTURA = 250;

/** Desenho simples das rotas (linha reta entre as paradas), na cor de cada equipe. */
function MiniMapa({ titulo, resumo, todas }: { titulo: string; resumo: Resumo; todas: Parada[] }) {
  const xy = useMemo(() => {
    const pts = [...todas, ...resumo.linhas.map((l) => l.equipe.base)];
    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    const [s, n, o, l] = [
      Math.min(...lats),
      Math.max(...lats),
      Math.min(...lngs),
      Math.max(...lngs),
    ];
    const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
    const esc = Math.min(
      (LARGURA - 20) / Math.max(1e-6, (l - o) * k),
      (ALTURA - 20) / Math.max(1e-6, n - s),
    );
    const dx = (LARGURA - (l - o) * k * esc) / 2;
    const dy = (ALTURA - (n - s) * esc) / 2;
    return (p: { lat: number; lng: number }) =>
      [dx + (p.lng - o) * k * esc, dy + (n - p.lat) * esc] as const;
  }, [todas, resumo]);
  return (
    <svg
      viewBox={`0 0 ${LARGURA} ${ALTURA}`}
      role="img"
      aria-label={`Rotas da opção ${titulo}`}
      className="block w-full rounded-b-lg bg-[#17212b]"
    >
      {todas.map((p) => {
        const [x, y] = xy(p);
        return <circle key={p.id} cx={x} cy={y} r={1.3} fill="#7b8a99" />;
      })}
      {resumo.linhas.map(({ equipe, paradas }) => (
        <g key={equipe.id} style={{ color: corEquipe(equipe.cor) }}>
          <title>{equipe.nome}</title>
          <polyline
            points={[equipe.base, ...paradas].map((p) => xy(p).join(",")).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          {paradas.map((p) => {
            const [x, y] = xy(p);
            return <circle key={p.id} cx={x} cy={y} r={2.4} fill="currentColor" />;
          })}
        </g>
      ))}
    </svg>
  );
}

function Tabela({
  cabecalho,
  linhas,
}: {
  cabecalho: string[];
  linhas: { id: string; celulas: string[] }[];
}) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left text-xs text-muted-foreground">
          {cabecalho.map((c, i) => (
            <th key={i} scope="col" className={cn("py-1.5 font-medium", i && "text-right")}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => (
          <tr key={l.id} className="border-b border-border/60 last:border-0">
            {l.celulas.map((c, i) => (
              <td key={i} className={cn("py-1.5", i && "tabular text-right")}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
