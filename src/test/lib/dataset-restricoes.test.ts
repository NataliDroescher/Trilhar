import { describe, expect, it } from "vitest";
import { construirDataset, type PlanilhaLida } from "@/lib/excel/buildDataset";
import {
  parseHora,
  parseListaCodigoValor,
  parseListaIds,
  parseSimNao,
} from "@/lib/excel/normalize";
import { combinarRequisitos, intersecaoJanela } from "@/lib/excel/visitas";

describe("parsers das colunas novas", () => {
  it("horário em vários formatos", () => {
    expect(parseHora("08:30")).toBe(510);
    expect(parseHora("14h")).toBe(840);
    expect(parseHora("7h15")).toBe(435);
    expect(parseHora(0.5)).toBe(720); // fração de dia do Excel
    expect(parseHora(9)).toBe(540);
    expect(parseHora("25:00")).toBeNull();
    expect(parseHora("abc")).toBeNull();
  });
  it("listas código:valor", () => {
    expect(parseListaCodigoValor("Elétrica:3; poda")).toEqual([
      { codigo: "ELETRICA", valor: 3 },
      { codigo: "PODA", valor: 1 },
    ]);
    expect(parseListaCodigoValor("cabo 10mm=2, conector:4")).toEqual([
      { codigo: "CABO_10MM", valor: 2 },
      { codigo: "CONECTOR", valor: 4 },
    ]);
  });
  it("ids e sim/não", () => {
    expect(parseListaIds("nt1; NT2 ,nt3")).toEqual(["NT1", "NT2", "NT3"]);
    expect(parseSimNao("Sim")).toBe(true);
    expect(parseSimNao("não")).toBe(false);
  });
});

describe("combinação de requisitos e janelas", () => {
  it("maior nível, soma de materiais, clima mais restritivo", () => {
    const r = combinarRequisitos([
      {
        habilidades: [{ codigo: "E", nivel: 2 }],
        materiais: [{ codigo: "C", quantidade: 1 }],
        clima: { ventoKmhMax: 50 },
        equipesNecessarias: 1,
      },
      {
        habilidades: [{ codigo: "E", nivel: 3 }],
        materiais: [{ codigo: "C", quantidade: 2 }],
        clima: { ventoKmhMax: 40, semTempestade: true },
        equipesNecessarias: 2,
      },
    ]);
    expect(r).toEqual({
      habilidades: [{ codigo: "E", nivel: 3 }],
      materiais: [{ codigo: "C", quantidade: 3 }],
      clima: { ventoKmhMax: 40, semTempestade: true },
      equipesNecessarias: 2,
    });
  });
  it("interseção de janelas", () => {
    expect(
      intersecaoJanela({ inicioMin: 480, fimMin: 720 }, { inicioMin: 600, fimMin: 900 }),
    ).toEqual({ inicioMin: 600, fimMin: 720 });
    expect(
      intersecaoJanela({ inicioMin: 480, fimMin: 540 }, { inicioMin: 600, fimMin: 900 }),
    ).toBeNull();
  });
});

describe("planilhas com colunas de programação", () => {
  const planilhas = (): PlanilhaLida[] => [
    {
      arquivo: "equipamentos.xlsx",
      tipo: "equipamentos",
      linhas: [
        { ID_Equipamento: "E1", Latitude: -30, Longitude: -51 },
        { ID_Equipamento: "E2", Latitude: -30.01, Longitude: -51 },
      ],
    },
    {
      arquivo: "notas.xlsx",
      tipo: "notas",
      linhas: [
        {
          ID_Nota: "N1",
          ID_Equipamento: "E1",
          Tipo_Servico: "Religação",
          Status: "Pendente",
          Janela_Inicio: "08:00",
          Janela_Fim: "10:00",
        },
        {
          ID_Nota: "N2",
          ID_Equipamento: "E1",
          Tipo_Servico: "Poda",
          Status: "Pendente",
          Janela_Inicio: "14:00",
          Janela_Fim: "16:00",
        },
        { ID_Nota: "N3", ID_Equipamento: "E1", Tipo_Servico: "Poda", Status: "Pendente" },
        {
          ID_Nota: "N4",
          ID_Equipamento: "E2",
          Tipo_Servico: "Poda",
          Status: "Pendente",
          Depende_De: "N2",
          Data_Limite: "30/11/2026",
        },
        {
          ID_Nota: "N5",
          ID_Equipamento: "E2",
          Tipo_Servico: "Poda",
          Status: "Pendente",
          Janela_Inicio: "18:00",
          Janela_Fim: "09:00",
        },
      ],
    },
    {
      arquivo: "prioridades.xlsx",
      tipo: "prioridades",
      linhas: [
        { Tipo_Servico: "Religação", Prioridade: 1, Prazo_Dias: 1 },
        { Tipo_Servico: "Poda", Prioridade: 3, Prazo_Dias: 10 },
      ],
    },
    {
      arquivo: "tempos.xlsx",
      tipo: "tempos",
      linhas: [
        {
          Tipo_Servico: "Religação",
          Tempo_Solucao_Min: 40,
          Habilidades: "ELETRICA:3",
          Materiais: "FUSIVEL:2",
          Vento_Max_kmh: 50,
          Sem_Tempestade: "S",
        },
        { Tipo_Servico: "Poda", Tempo_Solucao_Min: 60 },
      ],
    },
    {
      arquivo: "equipes.xlsx",
      tipo: "equipes",
      linhas: [
        {
          ID_Equipe: "A",
          Base_Latitude: -30,
          Base_Longitude: -51,
          Jornada_Horas: 8,
          Habilidades: "ELETRICA:4; PODA:2",
          Inicio_Jornada: "07:30",
          Almoco_Inicio: "11:30",
          Almoco_Fim: "13:30",
          Almoco_Min: 60,
          Hora_Extra_Max_Min: 60,
          Raio_Max_Km: 40,
          Estoque: "FUSIVEL:10",
        },
        { ID_Equipe: "B", Base_Latitude: -30, Base_Longitude: -51 },
      ],
    },
  ];

  const { dataset, diagnostico } = construirDataset(planilhas());

  it("divide o equipamento quando as janelas das notas não se cruzam", () => {
    const e1 = dataset.paradas.filter((p) => (p.idEquipamento ?? p.id) === "E1");
    expect(e1.map((p) => [p.id, p.notas.map((n) => n.id)])).toEqual([
      ["E1", ["N1", "N3"]],
      ["E1#2", ["N2"]],
    ]);
    expect(e1[0]!.janela).toEqual({ inicioMin: 480, fimMin: 600 });
    expect(e1[1]!.janela).toEqual({ inicioMin: 840, fimMin: 960 });
  });

  it("aplica os requisitos do tipo de serviço às notas e às visitas", () => {
    const e1 = dataset.paradas.find((p) => p.id === "E1")!;
    expect(e1.requisitos).toEqual({
      habilidades: [{ codigo: "ELETRICA", nivel: 3 }],
      materiais: [{ codigo: "FUSIVEL", quantidade: 2 }],
      clima: { ventoKmhMax: 50, semTempestade: true },
      equipesNecessarias: 1,
    });
  });

  it("dependência entre notas vira dependência entre visitas; prazo explícito tem precedência", () => {
    const e2 = dataset.paradas.find((p) => p.id === "E2")!;
    expect(e2.dependeDe).toEqual(["E1#2"]);
    expect(e2.prazo?.getDate()).toBe(30);
  });

  it("janela inválida é ignorada com aviso", () => {
    expect(
      diagnostico.itens.find((i) => i.titulo.includes("janela/preferência"))?.registros,
    ).toEqual(["N5"]);
    expect(
      diagnostico.itens.find((i) => i.titulo === "Restrições de programação detectadas"),
    ).toBeTruthy();
  });

  it("lê os atributos opcionais das equipes", () => {
    const a = dataset.equipesFonte.find((e) => e.id === "A")!;
    expect(a).toMatchObject({
      habilidades: { ELETRICA: 4, PODA: 2 },
      inicioJornada: "07:30",
      almoco: { inicioMin: 690, fimMin: 810, duracaoMin: 60 },
      horaExtraMaxMin: 60,
      raioMaxKm: 40,
      estoque: { FUSIVEL: 10 },
    });
    const b = dataset.equipesFonte.find((e) => e.id === "B")!;
    expect(b).toEqual({ id: "B", nome: "B", base: { lat: -30, lng: -51 }, jornadaHoras: 8 });
  });
});
