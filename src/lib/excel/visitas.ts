/**
 * Monta as visitas (Parada) a partir das notas pendentes de cada equipamento.
 *
 * - Requisitos das notas são combinados: maior nível por habilidade, soma dos materiais,
 *   limite climático mais restritivo e o maior número de equipes simultâneas.
 * - Janelas: a visita usa a interseção das janelas das notas. Se as janelas de notas do mesmo
 *   equipamento não se cruzam, o equipamento gera visitas separadas (`EQ#2`, `EQ#3`…).
 * - Dependências entre notas viram dependências entre visitas.
 * - Prazo (SLA) da nota: dataLimite, ou dataAbertura + prazoDias; a visita usa o mais próximo.
 *
 * Sem colunas novas nas planilhas, o resultado é exatamente o de antes: uma visita por equipamento.
 */
import type { Equipamento, Nota, Parada } from "@/lib/domain/types";
import type { JanelaTempo, LimitesClimaticos, RequisitosServico } from "@/lib/scheduling/modelo";
import { compararDatas } from "./buildDataset";
import { normalizeKey } from "./normalize";
import { comRegraClimaPadrao } from "@/lib/weather/regras";

export function prazoDaNota(n: Nota): Date | null {
  if (n.dataLimite) return n.dataLimite;
  if (n.dataAbertura && n.prazoDias !== null && n.prazoDias !== undefined)
    return new Date(n.dataAbertura.getTime() + n.prazoDias * 86_400_000);
  return null;
}

export function intersecaoJanela(
  a: JanelaTempo | undefined,
  b: JanelaTempo | undefined,
): JanelaTempo | undefined | null {
  if (!a) return b;
  if (!b) return a;
  const inicioMin = Math.max(a.inicioMin, b.inicioMin);
  const fimMin = Math.min(a.fimMin, b.fimMin);
  if (inicioMin > fimMin) return null;
  const ateConclusao = a.ateConclusao || b.ateConclusao;
  return ateConclusao ? { inicioMin, fimMin, ateConclusao } : { inicioMin, fimMin };
}

function menorOpcional(a: number | undefined, b: number | undefined) {
  return a === undefined ? b : b === undefined ? a : Math.min(a, b);
}
function maiorOpcional(a: number | undefined, b: number | undefined) {
  return a === undefined ? b : b === undefined ? a : Math.max(a, b);
}

export function combinarRequisitos(
  lista: (RequisitosServico | undefined)[],
): RequisitosServico | undefined {
  const reqs = lista.filter((r): r is RequisitosServico => !!r);
  if (!reqs.length) return undefined;
  const habilidades = new Map<string, number>();
  const materiais = new Map<string, number>();
  let clima: LimitesClimaticos | undefined;
  let equipes = 1;
  for (const r of reqs) {
    for (const h of r.habilidades)
      habilidades.set(h.codigo, Math.max(habilidades.get(h.codigo) ?? 0, h.nivel));
    for (const m of r.materiais)
      materiais.set(m.codigo, (materiais.get(m.codigo) ?? 0) + m.quantidade);
    if (r.clima) {
      const c = clima ?? {};
      const novo: LimitesClimaticos = {};
      const chuva = menorOpcional(c.chuvaMmHMax, r.clima.chuvaMmHMax);
      const vento = menorOpcional(c.ventoKmhMax, r.clima.ventoKmhMax);
      const rajada = menorOpcional(c.rajadaKmhMax, r.clima.rajadaKmhMax);
      const tMin = maiorOpcional(c.tempMinC, r.clima.tempMinC);
      const tMax = menorOpcional(c.tempMaxC, r.clima.tempMaxC);
      const prob = menorOpcional(c.probChuvaMaxPct, r.clima.probChuvaMaxPct);
      if (chuva !== undefined) novo.chuvaMmHMax = chuva;
      if (vento !== undefined) novo.ventoKmhMax = vento;
      if (rajada !== undefined) novo.rajadaKmhMax = rajada;
      if (tMin !== undefined) novo.tempMinC = tMin;
      if (tMax !== undefined) novo.tempMaxC = tMax;
      if (prob !== undefined) novo.probChuvaMaxPct = prob;
      if (c.semTempestade || r.clima.semTempestade) novo.semTempestade = true;
      clima = novo;
    }
    equipes = Math.max(equipes, r.equipesNecessarias);
  }
  const res: RequisitosServico = {
    habilidades: [...habilidades].map(([codigo, nivel]) => ({ codigo, nivel })),
    materiais: [...materiais].map(([codigo, quantidade]) => ({ codigo, quantidade })),
    equipesNecessarias: equipes,
  };
  if (clima) res.clima = clima;
  return res;
}

/** Agrupa notas cujas janelas se cruzam (notas sem janela entram no primeiro grupo). */
function agruparPorJanela(notas: Nota[]): { notas: Nota[]; janela: JanelaTempo | undefined }[] {
  const grupos: { notas: Nota[]; janela: JanelaTempo | undefined }[] = [];
  for (const n of notas) {
    let colocada = false;
    for (const g of grupos) {
      const j = intersecaoJanela(g.janela, n.janela);
      if (j !== null) {
        g.notas.push(n);
        g.janela = j;
        colocada = true;
        break;
      }
    }
    if (!colocada) grupos.push({ notas: [n], janela: n.janela });
  }
  return grupos;
}

export function montarVisitas(
  notasValidas: Nota[],
  equipamentos: Map<string, Equipamento>,
): Parada[] {
  const porEquip = new Map<string, Nota[]>();
  for (const n of notasValidas) {
    const arr = porEquip.get(n.idEquipamento) ?? [];
    arr.push(n);
    porEquip.set(n.idEquipamento, arr);
  }
  const paradas: Parada[] = [];
  const visitaDaNota = new Map<string, string>();
  porEquip.forEach((notas, idEq) => {
    const eq = equipamentos.get(idEq)!;
    notas.sort(
      (a, b) => a.prioridade - b.prioridade || compararDatas(a.dataAbertura, b.dataAbertura),
    );
    agruparPorJanela(notas).forEach((g, i) => {
      const id = i === 0 ? idEq : `${idEq}#${i + 1}`;
      const datas = g.notas.map((n) => n.dataAbertura).filter((d): d is Date => !!d);
      const p: Parada = {
        id,
        descricao: eq.descricao,
        endereco: eq.endereco,
        lat: eq.lat,
        lng: eq.lng,
        notas: g.notas,
        prioridade: Math.min(...g.notas.map((n) => n.prioridade)),
        tempoMin: g.notas.reduce((s, n) => s + n.tempoMin, 0),
        dataMaisAntiga: datas.length ? new Date(Math.min(...datas.map((d) => d.getTime()))) : null,
      };
      if (id !== idEq) p.idEquipamento = idEq;
      const requisitos = combinarRequisitos(g.notas.map((n) => n.requisitos));
      if (requisitos) p.requisitos = requisitos;
      if (g.janela) p.janela = g.janela;
      let preferencia: JanelaTempo | undefined;
      for (const n of g.notas)
        preferencia = intersecaoJanela(preferencia, n.preferencia) ?? preferencia;
      if (preferencia) p.preferencia = preferencia;
      const prazos = g.notas.map(prazoDaNota).filter((d): d is Date => !!d);
      if (prazos.length) p.prazo = new Date(Math.min(...prazos.map((d) => d.getTime())));
      g.notas.forEach((n) => visitaDaNota.set(n.id, id));
      paradas.push(p);
    });
  });
  // Dependências nota → nota viram visita → visita (ignora as que apontam para a própria visita ou para fora).
  for (const p of paradas) {
    const deps = new Set<string>();
    for (const n of p.notas)
      for (const d of n.dependeDe ?? []) {
        const v = visitaDaNota.get(d);
        if (v && v !== p.id) deps.add(v);
      }
    if (deps.size) p.dependeDe = [...deps];
  }
  paradas.sort(
    (a, b) => a.prioridade - b.prioridade || compararDatas(a.dataMaisAntiga, b.dataMaisAntiga),
  );
  return paradas;
}

/**
 * Aplica requisitos cadastrados na tela (por tipo de serviço, chave normalizada) sobre as visitas.
 * Devolve as mesmas visitas se não houver nada cadastrado.
 */
export function aplicarRequisitosPorTipo(
  paradas: Parada[],
  porTipo: Record<string, RequisitosServico>,
): Parada[] {
  if (!Object.keys(porTipo).length) return paradas;
  return paradas.map((p) => {
    if (!p.notas.some((n) => porTipo[normalizeKey(n.tipoServico)])) return p;
    const notas = p.notas.map((n) => {
      const r = comRegraClimaPadrao(n.tipoServico, porTipo[normalizeKey(n.tipoServico)]);
      return r ? { ...n, requisitos: r } : n;
    });
    const novo: Parada = { ...p, notas };
    const requisitos = combinarRequisitos(notas.map((n) => n.requisitos));
    if (requisitos) novo.requisitos = requisitos;
    else delete novo.requisitos;
    return novo;
  });
}
