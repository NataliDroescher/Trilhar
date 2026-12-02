import * as XLSX from "xlsx";
import type { Configuracao, NaoAtendida, Parada } from "@/lib/domain/types";
import type { RoteiroEquipe } from "@/hooks/useRoteiro";
import { minParaHoraSafe } from "@/lib/domain/format";

const r1 = (n: number) => Math.round(n * 10) / 10;

function nomeAba(nome: string, usados: Set<string>): string {
  const base =
    nome
      .replace(/[[\]:*?/\\]/g, " ")
      .trim()
      .slice(0, 28) || "Equipe";
  let n = base;
  let i = 2;
  while (usados.has(n.toLowerCase())) n = `${base.slice(0, 25)} (${i++})`;
  usados.add(n.toLowerCase());
  return n;
}

export function exportarExcel(opts: {
  roteiros: RoteiroEquipe[];
  naoAtendidas: NaoAtendida[];
  paradas: Map<string, Parada>;
  cfg: Configuracao;
  nomeProgramacao: string;
  dataProgramacao: string;
}) {
  const { roteiros, naoAtendidas, paradas, cfg } = opts;
  const wb = XLSX.utils.book_new();
  const usados = new Set<string>();

  const resumo = roteiros
    .filter((r) => r.paradas.length || r.equipe.ativa)
    .map((r) => ({
      Equipe: r.equipe.nome,
      ID_Equipe: r.equipe.id,
      Paradas: r.paradas.length,
      Servicos: r.metricas.servicos,
      Max_Servicos: r.equipe.maxServicos,
      KM_Total: r1(r.metricas.kmTotal),
      KM_Max: r.equipe.kmMax,
      Tempo_Servico_Min: Math.round(r.metricas.servicoMin),
      Tempo_Montar_Cena_Min: Math.round(r.metricas.preparoMin),
      Tempo_Deslocamento_Min: Math.round(r.metricas.deslocamentoMin),
      Tempo_Total_Min: Math.round(r.metricas.tempoTotalMin),
      Jornada_Horas: r.equipe.jornadaHoras,
      Inicio: minParaHoraSafe(r.metricas.inicioMin),
      Termino_Previsto: minParaHoraSafe(r.metricas.fimMin),
      Alertas: [
        r.metricas.violacoes.servicos && "serviços",
        r.metricas.violacoes.km && "KM",
        r.metricas.violacoes.jornada && "jornada",
      ]
        .filter(Boolean)
        .join(", "),
    }));
  const soma = (
    k: "Tempo_Servico_Min" | "Tempo_Montar_Cena_Min" | "Tempo_Deslocamento_Min" | "Tempo_Total_Min",
  ) => resumo.reduce((s, r) => s + r[k], 0);
  const wsResumo = XLSX.utils.json_to_sheet(resumo);
  XLSX.utils.sheet_add_aoa(
    wsResumo,
    [
      [],
      ["Programação", opts.nomeProgramacao || "—"],
      ["Data", opts.dataProgramacao],
      ["Distância", `Linha reta × ${cfg.fatorCorrecao}`],
      ["Velocidade média (km/h)", cfg.velocidadeKmh],
      ["Volta à base", cfg.retornarBase ? "Sim" : "Não"],
      ["Montar a cena (min por equipamento)", cfg.tempoPreparoMin ?? 0],
      [],
      ["Fechamento geral"],
      ["Paradas (equipamentos)", resumo.reduce((s, r) => s + r.Paradas, 0)],
      ["Serviços (notas)", resumo.reduce((s, r) => s + r.Servicos, 0)],
      ["Tempo de serviço (min)", soma("Tempo_Servico_Min")],
      ["Tempo de montar as cenas (min)", soma("Tempo_Montar_Cena_Min")],
      ["Tempo de deslocamento (min)", soma("Tempo_Deslocamento_Min")],
      ["Tempo total (min)", soma("Tempo_Total_Min")],
      ["Não atendidas", naoAtendidas.length],
    ],
    { origin: -1 },
  );
  XLSX.utils.book_append_sheet(wb, wsResumo, nomeAba("Resumo", usados));

  for (const r of roteiros) {
    if (!r.paradas.length) continue;
    const linhas = r.paradas.flatMap((p, i) => {
      const t = r.metricas.trechos[i]!;
      return p.notas.map((n, j) => ({
        Ordem: i + 1,
        ID_Equipamento: p.id,
        Descricao: p.descricao,
        Endereco: p.endereco,
        ID_Nota: n.id,
        Tipo_Servico: n.tipoServico,
        Prioridade: n.prioridade,
        Tempo_Solucao_Min: n.tempoMin,
        Trecho_km: j === 0 ? r1(t.distanciaKm) : "",
        Chegada_Prevista: j === 0 ? minParaHoraSafe(t.chegadaMin) : "",
        Saida_Prevista: j === 0 ? minParaHoraSafe(t.saidaMin) : "",
        Latitude: p.lat,
        Longitude: p.lng,
      }));
    });
    const ws = XLSX.utils.json_to_sheet(linhas);
    XLSX.utils.sheet_add_aoa(
      ws,
      [
        [],
        ["KM total", r1(r.metricas.kmTotal)],
        ["Tempo de montar as cenas (min)", Math.round(r.metricas.preparoMin)],
        ["Tempo total (min)", Math.round(r.metricas.tempoTotalMin)],
        ["Término previsto", minParaHoraSafe(r.metricas.fimMin)],
      ],
      { origin: -1 },
    );
    ws["!cols"] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 22 },
      { wch: 46 },
      { wch: 10 },
      { wch: 24 },
      { wch: 10 },
      { wch: 10 },
      { wch: 9 },
      { wch: 10 },
      { wch: 10 },
      { wch: 11 },
      { wch: 11 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, nomeAba(r.equipe.nome, usados));
  }

  const na = naoAtendidas.map((n) => {
    const p = paradas.get(n.idEquipamento);
    return {
      ID_Equipamento: n.idEquipamento,
      Endereco: p?.endereco ?? "",
      Notas: p?.notas.map((x) => x.id).join(", ") ?? "",
      Prioridade: p?.prioridade ?? "",
      Tempo_Solucao_Min: p?.tempoMin ?? "",
      Motivo: n.motivo,
      Detalhes: n.detalhes?.join(" | ") ?? "",
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    na.length
      ? XLSX.utils.json_to_sheet(na)
      : XLSX.utils.aoa_to_sheet([["Nenhuma nota ficou sem atendimento."]]),
    nomeAba("Não atendidas", usados),
  );

  XLSX.writeFile(wb, `roteiro-${opts.dataProgramacao}.xlsx`, { compression: true });
}
