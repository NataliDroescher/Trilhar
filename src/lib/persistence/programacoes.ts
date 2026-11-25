import { supabase } from "@/integrations/supabase/client";
import type { Configuracao, Equipe, NaoAtendida, Rotas } from "@/lib/domain/types";
import { CONFIG_PADRAO } from "@/lib/domain/types";

export interface ProgramacaoResumo {
  id: string;
  nome: string;
  data_programacao: string;
  updated_at: string;
  resumo: { equipes?: number; paradas?: number; naoAtendidas?: number };
}

export async function salvarProgramacao(p: {
  id: string | null;
  nome: string;
  data: string;
  cfg: Configuracao;
  equipes: Equipe[];
  rotas: Rotas;
  travadas: Record<string, boolean>;
  naoAtendidas: NaoAtendida[];
}): Promise<string> {
  const resumo = {
    equipes: p.equipes.filter((e) => e.ativa).length,
    paradas: Object.values(p.rotas).flat().length,
    naoAtendidas: p.naoAtendidas.length,
  };
  const linha = {
    nome: p.nome,
    data_programacao: p.data,
    config: p.cfg as never,
    nao_atendidas: p.naoAtendidas as never,
    resumo: resumo as never,
  };
  let id = p.id;
  if (id) {
    const { error } = await supabase.from("programacoes").update(linha).eq("id", id);
    if (error) throw error;
    const [a, b] = await Promise.all([
      supabase.from("atribuicoes").delete().eq("programacao_id", id),
      supabase.from("equipes").delete().eq("programacao_id", id),
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
  } else {
    const { data, error } = await supabase.from("programacoes").insert(linha).select("id").single();
    if (error) throw error;
    id = data.id;
  }
  const programacao_id = id!;
  if (p.equipes.length) {
    const { error } = await supabase.from("equipes").insert(
      p.equipes.map((e) => ({
        programacao_id,
        id_equipe: e.id,
        nome: e.nome,
        base_lat: e.base.lat,
        base_lng: e.base.lng,
        jornada_horas: e.jornadaHoras,
        max_servicos: e.maxServicos,
        km_max: e.kmMax,
        cor: e.cor,
        ativa: e.ativa,
        manual: e.manual,
      })),
    );
    if (error) throw error;
  }
  const atrib = Object.entries(p.rotas).flatMap(([id_equipe, ids]) =>
    ids.map((id_equipamento, i) => ({ programacao_id, id_equipe, id_equipamento, ordem: i + 1, travada: !!p.travadas[id_equipamento] })),
  );
  if (atrib.length) {
    const { error } = await supabase.from("atribuicoes").insert(atrib);
    if (error) throw error;
  }
  return programacao_id;
}

export async function listarProgramacoes(): Promise<ProgramacaoResumo[]> {
  const { data, error } = await supabase
    .from("programacoes")
    .select("id, nome, data_programacao, updated_at, resumo")
    .order("data_programacao", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as ProgramacaoResumo[];
}

export async function carregarProgramacao(id: string) {
  const [p, e, a] = await Promise.all([
    supabase.from("programacoes").select("*").eq("id", id).single(),
    supabase.from("equipes").select("*").eq("programacao_id", id),
    supabase.from("atribuicoes").select("*").eq("programacao_id", id).order("ordem"),
  ]);
  if (p.error) throw p.error;
  if (e.error) throw e.error;
  if (a.error) throw a.error;
  const equipes: Equipe[] = (e.data ?? []).map((x) => ({
    id: x.id_equipe,
    nome: x.nome,
    base: { lat: x.base_lat, lng: x.base_lng },
    jornadaHoras: Number(x.jornada_horas),
    maxServicos: x.max_servicos,
    kmMax: Number(x.km_max),
    cor: x.cor,
    ativa: x.ativa,
    manual: x.manual,
  }));
  const rotas: Rotas = {};
  const travadas: Record<string, boolean> = {};
  for (const x of a.data ?? []) {
    (rotas[x.id_equipe] ??= []).push(x.id_equipamento);
    if (x.travada) travadas[x.id_equipamento] = true;
  }
  return {
    programacao: { id: p.data.id, nome: p.data.nome, data: p.data.data_programacao },
    cfg: { ...CONFIG_PADRAO, ...((p.data.config as Partial<Configuracao>) ?? {}) },
    naoAtendidas: (p.data.nao_atendidas as unknown as NaoAtendida[]) ?? [],
    equipes,
    rotas,
    travadas,
  };
}

export async function excluirProgramacao(id: string) {
  const { error } = await supabase.from("programacoes").delete().eq("id", id);
  if (error) throw error;
}
