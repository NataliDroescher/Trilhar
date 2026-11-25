import type { Equipamento, EquipeFonte, Nota, NotaExecutada, Parada } from "@/lib/domain/types";
import {
  ARQUIVOS_ESPERADOS,
  normalizeKey,
  parseData,
  parseNumero,
  statusExecutada,
  statusPendente,
  type TipoArquivo,
} from "./normalize";

export type Linha = Record<string, unknown>;

export interface PlanilhaLida {
  arquivo: string;
  tipo: TipoArquivo;
  linhas: Linha[];
}

export type Severidade = "erro" | "aviso" | "info";

export interface ItemDiagnostico {
  severidade: Severidade;
  titulo: string;
  detalhe?: string;
  registros?: string[];
}

export interface Diagnostico {
  arquivos: { tipo: TipoArquivo; arquivo: string | null; linhas: number; obrigatorio: boolean }[];
  itens: ItemDiagnostico[];
  podeSeguir: boolean;
  resumo: {
    equipamentos: number;
    equipamentosValidos: number;
    notas: number;
    notasPendentes: number;
    notasValidas: number;
    notasExecutadas: number;
    paradas: number;
  };
}

export interface Dataset {
  paradas: Parada[];
  equipesFonte: EquipeFonte[];
  executadas: NotaExecutada[];
  tiposServico: string[];
  carregadoEm: Date;
}

const COLUNAS: Record<TipoArquivo, Record<string, string[]>> = {
  equipamentos: {
    id: ["idequipamento", "equipamento", "id"],
    descricao: ["descricao", "desc", "nome"],
    endereco: ["endereco", "logradouro"],
    lat: ["latitude", "lat"],
    lng: ["longitude", "lng", "lon", "long"],
  },
  notas: {
    id: ["idnota", "nota", "id"],
    idEquipamento: ["idequipamento", "equipamento"],
    tipoServico: ["tiposervico", "servico", "tipo"],
    dataAbertura: ["dataabertura", "abertura", "data"],
    status: ["status", "situacao"],
    equipeExecucao: ["equipeexecucao", "equipeexecutora", "equipeexecutou", "executadapor", "executor", "idequipe", "equipe"],
    dataExecucao: ["dataexecucao", "dataconclusao", "executadaem", "concluidaem", "datafechamento"],
  },
  prioridades: {
    tipoServico: ["tiposervico", "servico", "tipo"],
    idNota: ["idnota", "nota"],
    prioridade: ["prioridade", "prio"],
    prazoDias: ["prazodias", "prazo"],
  },
  tempos: {
    tipoServico: ["tiposervico", "servico", "tipo"],
    tempo: ["temposolucaomin", "temposolucao", "tempomin", "tempo", "minutos"],
  },
  equipes: {
    id: ["idequipe", "equipe", "id"],
    nome: ["nome", "descricao"],
    lat: ["baselatitude", "latitude", "lat"],
    lng: ["baselongitude", "longitude", "lng", "lon"],
    jornada: ["jornadahoras", "jornada", "horas"],
  },
};

const OBRIGATORIAS: Record<TipoArquivo, string[]> = {
  equipamentos: ["id", "lat", "lng"],
  notas: ["id", "idEquipamento", "tipoServico", "status"],
  prioridades: ["prioridade"],
  tempos: ["tipoServico", "tempo"],
  equipes: ["id", "lat", "lng"],
};

const ROTULO: Record<string, string> = {
  id: "ID",
  lat: "Latitude",
  lng: "Longitude",
  idEquipamento: "ID_Equipamento",
  tipoServico: "Tipo_Servico",
  status: "Status",
  prioridade: "Prioridade",
  tempo: "Tempo_Solucao_Min",
};

/** Descobre qual coluna real corresponde a cada campo lógico. */
function mapearColunas(tipo: TipoArquivo, linhas: Linha[]): Record<string, string | null> {
  const headers = new Set<string>();
  for (const l of linhas.slice(0, 20)) Object.keys(l).forEach((k) => headers.add(k));
  const porNorm = new Map<string, string>();
  headers.forEach((h) => porNorm.set(normalizeKey(h), h));
  const resultado: Record<string, string | null> = {};
  for (const [campo, aliases] of Object.entries(COLUNAS[tipo])) {
    resultado[campo] = null;
    for (const a of aliases) {
      const h = porNorm.get(a);
      if (h) {
        resultado[campo] = h;
        break;
      }
    }
  }
  // "id" genérico não pode capturar a coluna de outra entidade
  return resultado;
}

const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const chaveId = (v: unknown) => texto(v).toUpperCase();

export function construirDataset(planilhas: PlanilhaLida[]): { dataset: Dataset; diagnostico: Diagnostico } {
  const itens: ItemDiagnostico[] = [];
  const porTipo = new Map<TipoArquivo, PlanilhaLida>();
  for (const p of planilhas) if (!porTipo.has(p.tipo)) porTipo.set(p.tipo, p);

  const arquivos = ARQUIVOS_ESPERADOS.map((a) => {
    const p = porTipo.get(a.tipo);
    return { tipo: a.tipo, arquivo: p?.arquivo ?? null, linhas: p?.linhas.length ?? 0, obrigatorio: a.obrigatorio };
  });
  for (const a of arquivos) {
    if (!a.arquivo && a.obrigatorio)
      itens.push({ severidade: "erro", titulo: `Arquivo ${a.tipo}.xlsx não encontrado na pasta` });
    if (!a.arquivo && !a.obrigatorio)
      itens.push({
        severidade: "info",
        titulo: "equipes.xlsx não encontrado",
        detalhe: "Cadastre as equipes manualmente no sistema.",
      });
  }

  const colunas: Partial<Record<TipoArquivo, Record<string, string | null>>> = {};
  let colunasFaltando = false;
  porTipo.forEach((p, tipo) => {
    const map = mapearColunas(tipo, p.linhas);
    colunas[tipo] = map;
    const faltando = OBRIGATORIAS[tipo].filter((c) => !map[c]);
    if (tipo === "prioridades" && !map["tipoServico"] && !map["idNota"]) faltando.push("tipoServico");
    if (faltando.length) {
      if (tipo !== "equipes") colunasFaltando = true;
      itens.push({
        severidade: tipo === "equipes" ? "aviso" : "erro",
        titulo: `Colunas faltando em ${p.arquivo}`,
        detalhe: faltando.map((c) => ROTULO[c] ?? c).join(", "),
      });
    }
  });

  const get = (tipo: TipoArquivo, linha: Linha, campo: string) => {
    const col = colunas[tipo]?.[campo];
    return col ? linha[col] : undefined;
  };

  // Equipamentos
  const equipamentos = new Map<string, Equipamento>();
  const semCoord: string[] = [];
  const eqDuplicados: string[] = [];
  const eqLinhas = porTipo.get("equipamentos")?.linhas ?? [];
  const eqInfo = new Map<string, { descricao: string; endereco: string }>();
  for (const l of eqLinhas) {
    const id = chaveId(get("equipamentos", l, "id"));
    if (!id) continue;
    eqInfo.set(id, { descricao: texto(get("equipamentos", l, "descricao")), endereco: texto(get("equipamentos", l, "endereco")) });
    const lat = parseNumero(get("equipamentos", l, "lat"));
    const lng = parseNumero(get("equipamentos", l, "lng"));
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
      semCoord.push(id);
      continue;
    }
    if (equipamentos.has(id)) eqDuplicados.push(id);
    equipamentos.set(id, {
      id,
      descricao: texto(get("equipamentos", l, "descricao")),
      endereco: texto(get("equipamentos", l, "endereco")),
      lat,
      lng,
    });
  }
  if (semCoord.length)
    itens.push({
      severidade: "aviso",
      titulo: `${semCoord.length} equipamento(s) sem coordenadas válidas`,
      detalhe: "Serão ignorados no mapa e na roteirização.",
      registros: semCoord,
    });
  if (eqDuplicados.length)
    itens.push({
      severidade: "aviso",
      titulo: `${eqDuplicados.length} equipamento(s) duplicado(s)`,
      detalhe: "Foi mantida a última linha de cada um.",
      registros: eqDuplicados,
    });

  // Prioridades
  const prioPorTipo = new Map<string, { prioridade: number; prazo: number | null }>();
  const prioPorNota = new Map<string, { prioridade: number; prazo: number | null }>();
  for (const l of porTipo.get("prioridades")?.linhas ?? []) {
    const prioridade = parseNumero(get("prioridades", l, "prioridade"));
    if (prioridade === null) continue;
    const prazo = parseNumero(get("prioridades", l, "prazoDias"));
    const idNota = chaveId(get("prioridades", l, "idNota"));
    const tipoServ = normalizeKey(get("prioridades", l, "tipoServico"));
    if (idNota) prioPorNota.set(idNota, { prioridade, prazo });
    else if (tipoServ) prioPorTipo.set(tipoServ, { prioridade, prazo });
  }

  // Tempos
  const tempoPorTipo = new Map<string, number>();
  for (const l of porTipo.get("tempos")?.linhas ?? []) {
    const t = normalizeKey(get("tempos", l, "tipoServico"));
    const min = parseNumero(get("tempos", l, "tempo"));
    if (t && min !== null && min >= 0) tempoPorTipo.set(t, min);
  }

  // Notas
  const notasLinhas = porTipo.get("notas")?.linhas ?? [];
  let pendentes = 0;
  const semEquip: string[] = [];
  const equipSemCoord = new Set(semCoord);
  const notasEquipSemCoord: string[] = [];
  const semPrio: string[] = [];
  const semTempo: string[] = [];
  const notasDuplicadas: string[] = [];
  const vistas = new Set<string>();
  const notasValidas: Nota[] = [];
  const tipos = new Set<string>();
  const executadas: NotaExecutada[] = [];
  const executadasVistas = new Set<string>();

  for (const l of notasLinhas) {
    const id = chaveId(get("notas", l, "id"));
    if (!id) continue;
    const status = get("notas", l, "status");
    if (statusExecutada(status)) {
      if (executadasVistas.has(id)) continue;
      executadasVistas.add(id);
      const idEq = chaveId(get("notas", l, "idEquipamento"));
      const eq = equipamentos.get(idEq);
      const info = eqInfo.get(idEq);
      executadas.push({
        id,
        idEquipamento: idEq,
        tipoServico: texto(get("notas", l, "tipoServico")),
        equipeExecucao: texto(get("notas", l, "equipeExecucao")),
        dataExecucao: parseData(get("notas", l, "dataExecucao")),
        descricao: info?.descricao ?? "",
        endereco: info?.endereco ?? "",
        lat: eq?.lat ?? null,
        lng: eq?.lng ?? null,
      });
      continue;
    }
    if (!statusPendente(status)) continue;
    pendentes++;
    if (vistas.has(id)) {
      notasDuplicadas.push(id);
      continue;
    }
    vistas.add(id);
    const idEq = chaveId(get("notas", l, "idEquipamento"));
    const tipoServico = texto(get("notas", l, "tipoServico"));
    const tKey = normalizeKey(tipoServico);
    if (!equipamentos.has(idEq)) {
      if (equipSemCoord.has(idEq)) notasEquipSemCoord.push(id);
      else semEquip.push(`${id} → ${idEq || "(vazio)"}`);
      continue;
    }
    const prio = prioPorNota.get(id) ?? prioPorTipo.get(tKey);
    if (!prio) {
      semPrio.push(`${id} (${tipoServico || "sem tipo"})`);
      continue;
    }
    const tempo = tempoPorTipo.get(tKey);
    if (tempo === undefined) {
      semTempo.push(`${id} (${tipoServico || "sem tipo"})`);
      continue;
    }
    tipos.add(tipoServico);
    notasValidas.push({
      id,
      idEquipamento: idEq,
      tipoServico,
      dataAbertura: parseData(get("notas", l, "dataAbertura")),
      status: texto(get("notas", l, "status")),
      prioridade: prio.prioridade,
      prazoDias: prio.prazo,
      tempoMin: tempo,
    });
  }

  if (semEquip.length)
    itens.push({
      severidade: "aviso",
      titulo: `${semEquip.length} nota(s) com equipamento inexistente`,
      detalhe: "O ID_Equipamento não cruza com equipamentos.xlsx. Ignoradas.",
      registros: semEquip,
    });
  if (notasEquipSemCoord.length)
    itens.push({
      severidade: "aviso",
      titulo: `${notasEquipSemCoord.length} nota(s) em equipamentos sem coordenadas`,
      detalhe: "Ignoradas até que o equipamento tenha latitude/longitude.",
      registros: notasEquipSemCoord,
    });
  if (semPrio.length)
    itens.push({
      severidade: "aviso",
      titulo: `${semPrio.length} nota(s) sem prioridade`,
      detalhe: "Tipo de serviço não encontrado em prioridades.xlsx. Ignoradas.",
      registros: semPrio,
    });
  if (semTempo.length)
    itens.push({
      severidade: "aviso",
      titulo: `${semTempo.length} nota(s) sem tempo de solução`,
      detalhe: "Tipo de serviço não encontrado em tempos.xlsx. Ignoradas.",
      registros: semTempo,
    });
  if (notasDuplicadas.length)
    itens.push({
      severidade: "aviso",
      titulo: `${notasDuplicadas.length} nota(s) duplicada(s)`,
      detalhe: "Considerada apenas a primeira ocorrência.",
      registros: notasDuplicadas,
    });

  // Paradas
  const porEquip = new Map<string, Nota[]>();
  for (const n of notasValidas) {
    const arr = porEquip.get(n.idEquipamento) ?? [];
    arr.push(n);
    porEquip.set(n.idEquipamento, arr);
  }
  const paradas: Parada[] = [];
  porEquip.forEach((notas, idEq) => {
    const eq = equipamentos.get(idEq)!;
    notas.sort((a, b) => a.prioridade - b.prioridade || compararDatas(a.dataAbertura, b.dataAbertura));
    const datas = notas.map((n) => n.dataAbertura).filter((d): d is Date => !!d);
    paradas.push({
      id: idEq,
      descricao: eq.descricao,
      endereco: eq.endereco,
      lat: eq.lat,
      lng: eq.lng,
      notas,
      prioridade: Math.min(...notas.map((n) => n.prioridade)),
      tempoMin: notas.reduce((s, n) => s + n.tempoMin, 0),
      dataMaisAntiga: datas.length ? new Date(Math.min(...datas.map((d) => d.getTime()))) : null,
    });
  });
  paradas.sort((a, b) => a.prioridade - b.prioridade || compararDatas(a.dataMaisAntiga, b.dataMaisAntiga));

  // Equipes
  const equipesFonte: EquipeFonte[] = [];
  const equipesInvalidas: string[] = [];
  for (const l of porTipo.get("equipes")?.linhas ?? []) {
    const id = texto(get("equipes", l, "id"));
    if (!id) continue;
    const lat = parseNumero(get("equipes", l, "lat"));
    const lng = parseNumero(get("equipes", l, "lng"));
    if (lat === null || lng === null) {
      equipesInvalidas.push(id);
      continue;
    }
    equipesFonte.push({
      id,
      nome: texto(get("equipes", l, "nome")) || id,
      base: { lat, lng },
      jornadaHoras: parseNumero(get("equipes", l, "jornada")) ?? 8,
    });
  }
  if (equipesInvalidas.length)
    itens.push({
      severidade: "aviso",
      titulo: `${equipesInvalidas.length} equipe(s) sem base válida`,
      registros: equipesInvalidas,
    });

  const temErro = itens.some((i) => i.severidade === "erro");
  if (!temErro && !colunasFaltando && paradas.length === 0)
    itens.push({ severidade: "aviso", titulo: "Nenhuma nota pendente válida encontrada" });

  return {
    dataset: {
      paradas,
      equipesFonte,
      executadas: executadas.sort((a, b) => compararDatas(b.dataExecucao, a.dataExecucao) || a.id.localeCompare(b.id)),
      tiposServico: [...tipos].sort((a, b) => a.localeCompare(b, "pt-BR")),
      carregadoEm: new Date(),
    },
    diagnostico: {
      arquivos,
      itens,
      podeSeguir: !temErro,
      resumo: {
        equipamentos: eqLinhas.length,
        equipamentosValidos: equipamentos.size,
        notas: notasLinhas.length,
        notasPendentes: pendentes,
        notasValidas: notasValidas.length,
        notasExecutadas: executadas.length,
        paradas: paradas.length,
      },
    },
  };
}

export function compararDatas(a: Date | null, b: Date | null): number {
  if (a && b) return a.getTime() - b.getTime();
  if (a) return -1;
  if (b) return 1;
  return 0;
}
