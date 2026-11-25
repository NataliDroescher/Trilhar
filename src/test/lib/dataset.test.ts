import { describe, expect, it } from "vitest";
import { construirDataset } from "@/lib/excel/buildDataset";
import { identificarArquivo, statusPendente } from "@/lib/excel/normalize";

describe("leitura das planilhas", () => {
  it("identifica arquivos ignorando maiúsculas e acentos", () => {
    expect(identificarArquivo("EQUIPAMENTOS.xlsx")).toBe("equipamentos");
    expect(identificarArquivo("Prioridádes.xlsx")).toBe("prioridades");
    expect(identificarArquivo("Tempos_2026.xlsx")).toBe("tempos");
    expect(identificarArquivo("outro.xlsx")).toBeNull();
  });
  it("considera só status pendente/aberta", () => {
    expect(statusPendente("Pendente")).toBe(true);
    expect(statusPendente("ABERTA")).toBe(true);
    expect(statusPendente("Concluída")).toBe(false);
  });

  const base = () => [
    {
      arquivo: "equipamentos.xlsx",
      tipo: "equipamentos" as const,
      linhas: [
        { ID_Equipamento: "E1", Descricao: "T1", Endereco: "Rua A", Latitude: -22.9, Longitude: -47.06 },
        { ID_Equipamento: "E2", Descricao: "T2", Endereco: "Rua B", Latitude: null, Longitude: -47.06 },
      ],
    },
    {
      arquivo: "notas.xlsx",
      tipo: "notas" as const,
      linhas: [
        { ID_Nota: "N1", ID_Equipamento: "E1", Tipo_Servico: "Poda", Data_Abertura: "10/11/2026", Status: "Pendente" },
        { ID_Nota: "N2", ID_Equipamento: "E1", Tipo_Servico: "Falta de energia", Data_Abertura: "12/11/2026", Status: "Aberta" },
        { ID_Nota: "N3", ID_Equipamento: "E1", Tipo_Servico: "Poda", Status: "Concluída" },
        { ID_Nota: "N4", ID_Equipamento: "E9", Tipo_Servico: "Poda", Status: "Pendente" },
        { ID_Nota: "N5", ID_Equipamento: "E2", Tipo_Servico: "Poda", Status: "Pendente" },
        { ID_Nota: "N6", ID_Equipamento: "E1", Tipo_Servico: "Desconhecido", Status: "Pendente" },
      ],
    },
    {
      arquivo: "prioridades.xlsx",
      tipo: "prioridades" as const,
      linhas: [
        { Tipo_Servico: "Poda", Prioridade: 3, Prazo_Dias: 5 },
        { Tipo_Servico: "Falta de energia", Prioridade: 1, Prazo_Dias: 0 },
      ],
    },
    {
      arquivo: "tempos.xlsx",
      tipo: "tempos" as const,
      linhas: [
        { Tipo_Servico: "poda", Tempo_Solucao_Min: 60 },
        { Tipo_Servico: "Falta de Energia", Tempo_Solucao_Min: 45 },
      ],
    },
  ];

  it("cruza as tabelas e agrupa notas por equipamento com a maior prioridade", () => {
    const { dataset } = construirDataset(base());
    expect(dataset.paradas).toHaveLength(1);
    const p = dataset.paradas[0]!;
    expect(p.notas.map((n) => n.id)).toEqual(["N2", "N1"]);
    expect(p.prioridade).toBe(1);
    expect(p.tempoMin).toBe(105);
  });

  it("aponta registros inválidos no diagnóstico e permite seguir", () => {
    const { diagnostico } = construirDataset(base());
    const titulos = diagnostico.itens.map((i) => i.titulo).join(" | ");
    expect(titulos).toContain("sem coordenadas");
    expect(titulos).toContain("equipamento inexistente");
    expect(titulos).toContain("sem prioridade");
    expect(diagnostico.podeSeguir).toBe(true);
  });

  it("bloqueia quando falta arquivo obrigatório", () => {
    const { diagnostico } = construirDataset(base().filter((p) => p.tipo !== "tempos"));
    expect(diagnostico.podeSeguir).toBe(false);
  });

  it("aceita prioridade por ID_Nota", () => {
    const planilhas = base();
    planilhas[2]!.linhas.push({ ID_Nota: "N1", Prioridade: 2 } as never);
    const { dataset } = construirDataset(planilhas);
    expect(dataset.paradas[0]!.notas.find((n) => n.id === "N1")?.prioridade).toBe(2);
  });
});
