import type { Equipamento, EquipeFonte, Nota, NotaExecutada, Parada } from "@/lib/domain/types";
import { comRegraClimaPadrao } from "@/lib/weather/regras";
import type {
  Intervalo,
  JanelaTempo,
  LimitesClimaticos,
  RequisitosServico,
} from "@/lib/scheduling/modelo";
import {
  ARQUIVOS_ESPERADOS,
  normalizeKey,
  parseData,
  parseHora,
  parseListaCodigoValor,
  parseListaIds,
  parseNumero,
  parseSimNao,
  statusExecutada,
  statusPendente,
  type TipoArquivo,
} from "./normalize";
import { montarVisitas } from "./visitas";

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
    equipeExecucao: [
      "equipeexecucao",
      "equipeexecutora",
      "equipeexecutou",
      "executadapor",
      "executor",
      "idequipe",
      "equipe",
    ],
    dataExecucao: ["dataexecucao", "dataconclusao", "executadaem", "concluidaem", "datafechamento"],
    // opcionais (motor de programação)
    janelaInicio: ["janelainicio", "acessoinicio", "horariocombinadoinicio"],
    janelaFim: ["janelafim", "acessofim", "horariocombinadofim"],
    janelaAteConclusao: ["janelaateconclusao", "concluirnajanela", "terminarnajanela"],
    preferenciaInicio: ["preferenciainicio", "horapreferidainicio"],
    preferenciaFim: ["preferenciafim", "horapreferidafim"],
    dependeDe: ["dependede", "dependencia", "notapredecessora", "predecessora"],
    dataLimite: ["datalimite", "datavencimento", "vencimento"],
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
    // opcionais: requisitos do tipo de serviço
    habilidades: ["habilidades", "habilidadesexigidas", "certificacoes", "habilidade"],
    materiais: ["materiais", "material", "pecas"],
    chuvaMax: ["chuvamaxmmh", "chuvamax", "chuvamaxima"],
    ventoMax: ["ventomaxkmh", "ventomax", "ventomaximo"],
    rajadaMax: ["rajadamaxkmh", "rajadamax", "rajadamaxima"],
    semTempestade: ["semtempestade", "semraio", "impedidotempestade"],
    tempMin: ["tempminc", "tempmin", "temperaturaminima"],
    tempMax: ["tempmaxc", "tempmax", "temperaturamaxima"],
    equipesNecessarias: ["equipesnecessarias", "qtdequipes", "equipessimultaneas"],
  },
  equipes: {
    id: ["idequipe", "equipe", "id"],
    nome: ["nome", "descricao"],
    lat: ["baselatitude", "latitude", "lat"],
    lng: ["baselongitude", "longitude", "lng", "lon"],
    jornada: ["jornadahoras", "jornada", "horas"],
    // opcionais
    habilidades: ["habilidades", "certificacoes", "habilidade"],
    inicioJornada: ["iniciojornada", "horainicio", "inicioturno"],
    almocoInicio: ["almocoinicio", "intervaloinicio"],
    almocoFim: ["almocofim", "intervalofim"],
    almocoMin: ["almocomin", "intervalomin", "duracaoalmoco"],
    horaExtraMax: ["horaextramaxmin", "horaextramax", "hemaxmin"],
    raioMax: ["raiomaxkm", "raiomax", "raio"],
    estoque: ["estoque", "materiais"],
    maxServicos: ["maxservicos", "servicosmax"],
    kmMax: ["kmmax", "kmmaximo"],
    regiao: ["regiao"],
    divisao: ["divisao"],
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

export function construirDataset(planilhas: PlanilhaLida[]): {
  dataset: Dataset;
  diagnostico: Diagnostico;
} {
  const itens: ItemDiagnostico[] = [];
  const porTipo = new Map<TipoArquivo, PlanilhaLida>();
  for (const p of planilhas) if (!porTipo.has(p.tipo)) porTipo.set(p.tipo, p);

  const arquivos = ARQUIVOS_ESPERADOS.map((a) => {
    const p = porTipo.get(a.tipo);
    return {
      tipo: a.tipo,
      arquivo: p?.arquivo ?? null,
      linhas: p?.linhas.length ?? 0,
      obrigatorio: a.obrigatorio,
    };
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
    if (tipo === "prioridades" && !map["tipoServico"] && !map["idNota"])
      faltando.push("tipoServico");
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
    eqInfo.set(id, {
      descricao: texto(get("equipamentos", l, "descricao")),
      endereco: texto(get("equipamentos", l, "endereco")),
    });
    const lat = parseNumero(get("equipamentos", l, "lat"));
    const lng = parseNumero(get("equipamentos", l, "lng"));
    if (
      lat === null ||
      lng === null ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180 ||
      (lat === 0 && lng === 0)
    ) {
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
  const requisitosPorTipo = new Map<string, RequisitosServico>();
  for (const l of porTipo.get("tempos")?.linhas ?? []) {
    const t = normalizeKey(get("tempos", l, "tipoServico"));
    const min = parseNumero(get("tempos", l, "tempo"));
    if (t && min !== null && min >= 0) tempoPorTipo.set(t, min);
    const req = lerRequisitos((campo) => get("tempos", l, campo));
    if (t && req) requisitosPorTipo.set(t, req);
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
  const horariosInvalidos: string[] = [];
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
    const nota: Nota = {
      id,
      idEquipamento: idEq,
      tipoServico,
      dataAbertura: parseData(get("notas", l, "dataAbertura")),
      status: texto(get("notas", l, "status")),
      prioridade: prio.prioridade,
      prazoDias: prio.prazo,
      tempoMin: tempo,
    };
    const req = comRegraClimaPadrao(tipoServico, requisitosPorTipo.get(tKey));
    if (req) nota.requisitos = req;
    const janela = lerJanela(get("notas", l, "janelaInicio"), get("notas", l, "janelaFim"));
    if (janela === "invalida") horariosInvalidos.push(id);
    else if (janela) {
      if (parseSimNao(get("notas", l, "janelaAteConclusao"))) janela.ateConclusao = true;
      nota.janela = janela;
    }
    const pref = lerJanela(get("notas", l, "preferenciaInicio"), get("notas", l, "preferenciaFim"));
    if (pref === "invalida") horariosInvalidos.push(id);
    else if (pref) nota.preferencia = pref;
    const deps = parseListaIds(get("notas", l, "dependeDe")).filter((d) => d !== id);
    if (deps.length) nota.dependeDe = deps;
    const limite = parseData(get("notas", l, "dataLimite"));
    if (limite) nota.dataLimite = limite;
    notasValidas.push(nota);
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
  if (horariosInvalidos.length)
    itens.push({
      severidade: "aviso",
      titulo: `${horariosInvalidos.length} nota(s) com janela/preferência de horário inválida`,
      detalhe: "Use HH:MM e início antes do fim. A janela foi ignorada.",
      registros: horariosInvalidos,
    });
  if (notasDuplicadas.length)
    itens.push({
      severidade: "aviso",
      titulo: `${notasDuplicadas.length} nota(s) duplicada(s)`,
      detalhe: "Considerada apenas a primeira ocorrência.",
      registros: notasDuplicadas,
    });

  // Paradas (visitas)
  const paradas: Parada[] = montarVisitas(notasValidas, equipamentos);
  const recursosDetectados = [
    requisitosPorTipo.size ? `requisitos de ${requisitosPorTipo.size} tipo(s) de serviço` : "",
    notasValidas.some((n) => n.janela) ? "janelas de horário" : "",
    notasValidas.some((n) => n.dependeDe) ? "dependências entre notas" : "",
    paradas.some((p) => p.idEquipamento)
      ? "equipamentos divididos em mais de uma visita por janelas incompatíveis"
      : "",
  ].filter(Boolean);
  if (recursosDetectados.length)
    itens.push({
      severidade: "info",
      titulo: "Restrições de programação detectadas",
      detalhe: recursosDetectados.join("; "),
    });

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
    const eq: EquipeFonte = {
      id,
      nome: texto(get("equipes", l, "nome")) || id,
      base: { lat, lng },
      jornadaHoras: parseNumero(get("equipes", l, "jornada")) ?? 8,
    };
    const habilidades = parseListaCodigoValor(get("equipes", l, "habilidades"));
    if (habilidades.length)
      eq.habilidades = Object.fromEntries(habilidades.map((h) => [h.codigo, h.valor]));
    const inicio = parseHora(get("equipes", l, "inicioJornada"));
    if (inicio !== null)
      eq.inicioJornada = `${String(Math.floor(inicio / 60)).padStart(2, "0")}:${String(inicio % 60).padStart(2, "0")}`;
    const almoco = lerAlmoco(
      get("equipes", l, "almocoInicio"),
      get("equipes", l, "almocoFim"),
      get("equipes", l, "almocoMin"),
    );
    if (almoco) eq.almoco = almoco;
    const he = parseNumero(get("equipes", l, "horaExtraMax"));
    if (he !== null && he >= 0) eq.horaExtraMaxMin = he;
    const raio = parseNumero(get("equipes", l, "raioMax"));
    if (raio !== null && raio > 0) eq.raioMaxKm = raio;
    const estoqueCel = get("equipes", l, "estoque");
    if (estoqueCel !== null && estoqueCel !== undefined && estoqueCel !== "")
      eq.estoque = Object.fromEntries(
        parseListaCodigoValor(estoqueCel, 0).map((m) => [m.codigo, m.valor]),
      );
    const maxServ = parseNumero(get("equipes", l, "maxServicos"));
    if (maxServ !== null && maxServ > 0) eq.maxServicos = maxServ;
    const kmMax = parseNumero(get("equipes", l, "kmMax"));
    if (kmMax !== null && kmMax > 0) eq.kmMax = kmMax;
    const regiao = texto(get("equipes", l, "regiao"));
    if (regiao) eq.regiao = regiao;
    const divisao = texto(get("equipes", l, "divisao"));
    if (divisao) eq.divisao = divisao;
    equipesFonte.push(eq);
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
      executadas: executadas.sort(
        (a, b) => compararDatas(b.dataExecucao, a.dataExecucao) || a.id.localeCompare(b.id),
      ),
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

/** Requisitos de um tipo de serviço a partir das colunas opcionais de tempos.xlsx (undefined se nenhuma preenchida). */
function lerRequisitos(get: (campo: string) => unknown): RequisitosServico | undefined {
  const habilidades = parseListaCodigoValor(get("habilidades")).map((h) => ({
    codigo: h.codigo,
    nivel: h.valor,
  }));
  const materiais = parseListaCodigoValor(get("materiais")).map((m) => ({
    codigo: m.codigo,
    quantidade: m.valor,
  }));
  const clima: LimitesClimaticos = {};
  const num = (c: string) => parseNumero(get(c));
  const chuva = num("chuvaMax");
  const vento = num("ventoMax");
  const rajada = num("rajadaMax");
  const tMin = num("tempMin");
  const tMax = num("tempMax");
  if (chuva !== null) clima.chuvaMmHMax = chuva;
  if (vento !== null) clima.ventoKmhMax = vento;
  if (rajada !== null) clima.rajadaKmhMax = rajada;
  if (tMin !== null) clima.tempMinC = tMin;
  if (tMax !== null) clima.tempMaxC = tMax;
  if (parseSimNao(get("semTempestade"))) clima.semTempestade = true;
  const equipes = num("equipesNecessarias");
  const temClima = Object.keys(clima).length > 0;
  if (!habilidades.length && !materiais.length && !temClima && (equipes === null || equipes <= 1))
    return undefined;
  const r: RequisitosServico = {
    habilidades,
    materiais,
    equipesNecessarias: equipes !== null && equipes > 1 ? Math.round(equipes) : 1,
  };
  if (temClima) r.clima = clima;
  return r;
}

function lerJanela(ini: unknown, fim: unknown): JanelaTempo | "invalida" | undefined {
  const vazio = (v: unknown) => v === null || v === undefined || v === "";
  if (vazio(ini) && vazio(fim)) return undefined;
  const i = vazio(ini) ? 0 : parseHora(ini);
  const f = vazio(fim) ? 24 * 60 : parseHora(fim);
  if (i === null || f === null || i > f) return "invalida";
  return { inicioMin: i, fimMin: f };
}

function lerAlmoco(ini: unknown, fim: unknown, dur: unknown): Intervalo | undefined {
  const i = parseHora(ini);
  const f = parseHora(fim);
  if (i === null || f === null || f <= i) return undefined;
  const d = parseNumero(dur);
  return { inicioMin: i, fimMin: f, duracaoMin: d !== null && d > 0 ? d : 60 };
}
