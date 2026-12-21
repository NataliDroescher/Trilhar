/**
 * Cenário de exemplo do Rio Grande do Sul perto da operação real (CPFL RGE): equipamentos
 * espalhados por todos os municípios do estado, concentrados no Norte (Serra, Planalto,
 * Alto Uruguai, Missões) e na Região Metropolitana, com pouco no Sul; notas pendentes com
 * os serviços da operação (termografia e ultrassom incluídos) e equipes com bases espalhadas.
 *
 *   node scripts/gerar-cenario-rs.mjs                 → grava em public/exemplo-rs/
 *   node scripts/gerar-cenario-rs.mjs <pasta>         → grava em outra pasta
 *
 * As planilhas têm o mesmo formato das de public/exemplo (mesmas colunas), mais as colunas
 * opcionais de equipe que o Trilhar já lê (Max_Servicos, KM_Max).
 *
 * Coordenadas: cada ponto é sorteado dentro do contorno do município (malha do IBGE, em
 * scripts/base/municipios-rs.json) e só é aceito se houver terra a ~400 m em volta (não cai
 * no mar, no Guaíba nem nas lagoas dos Patos e Mirim). Nos municípios do litoral, que têm
 * lagoas costeiras dentro do contorno, os pontos ficam perto da sede.
 * Endereços, descrições e notas são fictícios. Semente fixa: rodar de novo gera os mesmos dados.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destino = path.resolve(process.argv[2] ?? path.join(raiz, "public", "exemplo-rs"));

const QTD_EQUIPAMENTOS = 5000;
const QTD_NOTAS_PENDENTES = 800;
/** Notas já concluídas ou canceladas nos últimos dias (aba "Executadas"). */
const QTD_NOTAS_HISTORICO = 120;
/** Data de referência (número de série do Excel): 21/12/2026. */
const HOJE = 46377;

/** Peso de cada região na quantidade de equipamentos (por porte de município). */
const PESO_REGIAO = { norte: 1, metropolitana: 1, centro: 0.6, sul: 0.2 };

// --- aleatório reproduzível (mulberry32) ---
let semente = 20261221;
const rnd = () => {
  semente |= 0;
  semente = (semente + 0x6d2b79f5) | 0;
  let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const entre = (a, b) => a + rnd() * (b - a);
const inteiro = (a, b) => Math.floor(entre(a, b + 1));
const escolher = (lista) => lista[Math.floor(rnd() * lista.length)];
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
function sortearPeso(lista, peso) {
  const total = lista.reduce((s, x) => s + peso(x), 0);
  let r = rnd() * total;
  for (const x of lista) if ((r -= peso(x)) <= 0) return x;
  return lista[lista.length - 1];
}

/**
 * Serviços da operação: [nome, tempo de solução (min), prioridade, prazo (dias), frequência].
 * Mesma lista de scripts/gerar-simulacao-rs.mjs, com "Termografia" no lugar de "Termovisão"
 * para casar com a regra de chuva (termografia e ultrassom não saem com chuva > 30%).
 */
const SERVICOS = [
  ["Indisponibilidade > 24 horas", 40, 1, 0, 5],
  ["Comissionamento", 30, 6, 15, 5],
  ["Bateria", 20, 2, 1, 8],
  ["Extra", 30, 2, 1, 5],
  ["LTE", 30, 3, 3, 8],
  ["Disponibilidade", 30, 5, 7, 8],
  ["Relay", 20, 4, 5, 7],
  ["Manutenção", 40, 4, 5, 12],
  ["Ultrassom", 60, 6, 15, 8],
  ["Termografia", 60, 6, 15, 8],
  ["Kaffa", 30, 3, 3, 6],
];

const TIPOS_EQUIPAMENTO = [
  ["Religador", 5],
  ["Chave seccionadora", 4],
  ["Transformador", 4],
  ["Regulador de tensão", 2],
  ["Banco de capacitores", 2],
  ["Medidor de fronteira", 1],
];

/**
 * 35 bases: [município, km máximo do dia]. Mais bases no Norte e na Região Metropolitana,
 * poucas no Centro e no Sul. Municípios com duas bases aparecem duas vezes.
 */
const BASES = [
  // Região Metropolitana (10)
  ["Porto Alegre", 120],
  ["Porto Alegre", 120],
  ["Canoas", 140],
  ["Gravataí", 160],
  ["Novo Hamburgo", 150],
  ["São Leopoldo", 150],
  ["Montenegro", 200],
  ["Taquara", 200],
  ["Osório", 220],
  ["Guaíba", 200],
  // Serra e Campos de Cima da Serra (7)
  ["Caxias do Sul", 160],
  ["Caxias do Sul", 160],
  ["Bento Gonçalves", 200],
  ["Vacaria", 280],
  ["Lagoa Vermelha", 280],
  ["Nova Prata", 250],
  ["Canela", 220],
  // Planalto, Alto Uruguai, Missões e Noroeste (12)
  ["Passo Fundo", 220],
  ["Passo Fundo", 220],
  ["Erechim", 250],
  ["Carazinho", 250],
  ["Frederico Westphalen", 280],
  ["Palmeira das Missões", 280],
  ["Ijuí", 250],
  ["Cruz Alta", 280],
  ["Santo Ângelo", 280],
  ["Santa Rosa", 280],
  ["Três Passos", 280],
  ["São Luiz Gonzaga", 300],
  // Centro e Vales (4)
  ["Santa Maria", 250],
  ["Santa Cruz do Sul", 220],
  ["Lajeado", 220],
  ["Soledade", 280],
  // Sul, Campanha e Fronteira (2)
  ["Pelotas", 300],
  ["Alegrete", 350],
];

const RUAS_URBANAS = [
  "Rua das Flores",
  "Av. Brasil",
  "Rua Independência",
  "Av. Farroupilha",
  "Rua XV de Novembro",
  "Rua Sete de Setembro",
  "Av. Bento Gonçalves",
  "Rua Júlio de Castilhos",
  "Av. Borges de Medeiros",
  "Rua Santos Dumont",
  "Rua dos Imigrantes",
  "Rua do Comércio",
  "Rua São José",
  "Av. Rio Branco",
  "Av. Osvaldo Aranha",
  "Av. Getúlio Vargas",
  "Rua Tiradentes",
  "Rua Marechal Floriano",
  "Rua da Estação",
  "Rua General Câmara",
  "Rua Duque de Caxias",
  "Rua Pinheiro Machado",
  "Av. Presidente Vargas",
  "Rua Ernesto Alves",
];
const BAIRROS = [
  "Centro",
  "Vila Nova",
  "São José",
  "Industrial",
  "Primavera",
  "Bela Vista",
  "Santa Teresa",
  "Boa Vista",
  "Progresso",
  "Jardim América",
  "São Cristóvão",
  "Planalto",
  "Floresta",
  "Santo Antônio",
  "Cidade Alta",
  "Medianeira",
];
const LOCAIS_RURAIS = [
  "Linha",
  "Estrada Geral",
  "Picada",
  "Rincão",
  "Passo",
  "Capela",
  "Faxinal",
  "Lajeado",
];
const NOMES_RURAIS = [
  "São Pedro",
  "Bonita",
  "Alegre",
  "Santa Lúcia",
  "Pinheiro",
  "Fortaleza",
  "São Roque",
  "dos Bugres",
  "Grande",
  "Formosa",
  "Paraíso",
  "Santo Isidoro",
  "do Meio",
  "Bela",
];

// --- municípios: contorno, região e porte ---
const { municipios } = JSON.parse(
  readFileSync(path.join(raiz, "scripts", "base", "municipios-rs.json"), "utf8"),
);
const porNome = new Map(municipios.map((m) => [m.nome, m]));

const dentroDoAnel = (x, y, anel) => {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i];
    const [xj, yj] = anel[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
};
const dentroDoMunicipio = (lng, lat, m) =>
  dentroDoAnel(lng, lat, m.contorno[0]) &&
  !m.contorno.slice(1).some((b) => dentroDoAnel(lng, lat, b));

for (const m of municipios) {
  const xs = m.contorno[0].map((p) => p[0]);
  const ys = m.contorno[0].map((p) => p[1]);
  m.caixa = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  // Litoral (Norte e Sul): lagoas costeiras ficam dentro do contorno → pontos perto da sede.
  m.litoral = m.lng > -50.9 && m.lat < -29.2;
  m.litoral ||= [
    "Mostardas",
    "Tavares",
    "São José do Norte",
    "Santa Vitória do Palmar",
    "Chuí",
  ].includes(m.nome);
}

/** Algum município do RS contém o ponto? (busca pela caixa primeiro) */
const emTerraNoRS = (lng, lat) =>
  municipios.some(
    (m) =>
      lng >= m.caixa[0] &&
      lng <= m.caixa[2] &&
      lat >= m.caixa[1] &&
      lat <= m.caixa[3] &&
      dentroDoMunicipio(lng, lat, m),
  );

/** ~400 m de terra em volta (4 direções), para não ficar na beira do mar, Guaíba ou lagoa. */
const MARGEM = 0.004;
const comMargem = (lng, lat) =>
  [
    [MARGEM, 0],
    [-MARGEM, 0],
    [0, MARGEM],
    [0, -MARGEM],
  ].every(([dx, dy]) => emTerraNoRS(lng + dx, lat + dy));

const KM_GRAU_LAT = 111.32;
/**
 * Sorteia um ponto em terra dentro do município. Urbano: em volta da sede (espalhamento cresce
 * com o porte). Rural: em qualquer lugar do contorno (litoral: até ~5 km da sede).
 */
function sortearPonto(m, urbano) {
  const cosLat = Math.cos((m.lat * Math.PI) / 180);
  for (let tentativa = 0; tentativa < 400; tentativa++) {
    let lat;
    let lng;
    if (urbano || m.litoral) {
      const sigmaKm = urbano ? 0.8 + 1.6 * Math.sqrt(m.porte / 100000) : 2.5;
      lat = m.lat + (gauss() * sigmaKm) / KM_GRAU_LAT;
      lng = m.lng + (gauss() * sigmaKm) / (KM_GRAU_LAT * cosLat);
    } else {
      lng = entre(m.caixa[0], m.caixa[2]);
      lat = entre(m.caixa[1], m.caixa[3]);
    }
    if (dentroDoMunicipio(lng, lat, m) && comMargem(lng, lat))
      return { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
  }
  throw new Error(`Não achei ponto em terra em ${m.nome}`);
}

const pesoMunicipio = (m) => Math.pow(m.porte / 1000, 0.75) * PESO_REGIAO[m.regiao];

function endereco(m, urbano) {
  if (urbano)
    return `${escolher(RUAS_URBANAS)}, ${inteiro(10, 3999)} - ${escolher(BAIRROS)}, ${m.nome} - RS`;
  if (rnd() < 0.25)
    return `${escolher(["RS", "BR", "ERS"])}-${inteiro(100, 599)}, km ${inteiro(1, 180)} - Interior, ${m.nome} - RS`;
  return `${escolher(LOCAIS_RURAIS)} ${escolher(NOMES_RURAIS)} - Interior, ${m.nome} - RS`;
}

// --- equipamentos ---
const equipamentos = [];
const cidadeDoEquipamento = new Map();
for (let k = 0; k < QTD_EQUIPAMENTOS; k++) {
  const m = sortearPeso(municipios, pesoMunicipio);
  const urbano = rnd() < (m.porte >= 100000 ? 0.8 : m.porte >= 30000 ? 0.6 : 0.35);
  const p = sortearPonto(m, urbano);
  const [tipo] = sortearPeso(TIPOS_EQUIPAMENTO, (t) => t[1]);
  const id = `EQ${String(k + 1).padStart(5, "0")}`;
  cidadeDoEquipamento.set(id, m);
  equipamentos.push({
    ID_Equipamento: id,
    Descricao: `${tipo} ${inteiro(1000, 9999)}`,
    Endereco: endereco(m, urbano),
    Latitude: p.lat,
    Longitude: p.lng,
  });
}

// --- notas ---
// Pendentes: 1 nota na maioria dos equipamentos sorteados, às vezes 2 (serviços diferentes).
// Abertura nos últimos 30 dias: parte já passou do prazo do serviço.
const notas = [];
let numNota = 0;
const novaNota = (eq, servico, extra) => ({
  ID_Nota: `NT${String(++numNota).padStart(6, "0")}`,
  ID_Equipamento: eq.ID_Equipamento,
  Tipo_Servico: servico,
  ...extra,
});
const sortearServico = (excluir) =>
  sortearPeso(
    SERVICOS.filter(([s]) => !excluir.has(s)),
    (s) => s[4],
  )[0];

const comNota = new Set();
while (numNota < QTD_NOTAS_PENDENTES) {
  const eq = escolher(equipamentos);
  if (comNota.has(eq.ID_Equipamento)) continue;
  comNota.add(eq.ID_Equipamento);
  const usados = new Set();
  const qtd = rnd() < 0.12 && numNota < QTD_NOTAS_PENDENTES - 1 ? 2 : 1;
  for (let j = 0; j < qtd; j++) {
    const servico = sortearServico(usados);
    usados.add(servico);
    notas.push(
      novaNota(eq, servico, {
        Data_Abertura: HOJE - inteiro(0, 30),
        Status: rnd() < 0.7 ? "Pendente" : "Aberta",
        Equipe_Execucao: null,
        Data_Execucao: null,
      }),
    );
  }
}

// --- equipes ---
const contagemBase = new Map();
const equipes = BASES.map(([cidade, kmMax], i) => {
  const m = porNome.get(cidade);
  if (!m) throw new Error(`Base sem município: ${cidade}`);
  contagemBase.set(cidade, (contagemBase.get(cidade) ?? 0) + 1);
  const n = contagemBase.get(cidade);
  const b = sortearPonto({ ...m, porte: Math.min(m.porte, 20000) }, true);
  return {
    ID_Equipe: `EQP${String(i + 1).padStart(2, "0")}`,
    Nome: `Equipe ${cidade}${BASES.filter(([c]) => c === cidade).length > 1 ? ` ${n}` : ""}`,
    Base_Latitude: b.lat,
    Base_Longitude: b.lng,
    Jornada_Horas: 8,
    Max_Servicos: 10,
    KM_Max: kmMax,
  };
});

// Histórico: concluídas (com equipe e data) e algumas canceladas, em equipamentos quaisquer.
for (let k = 0; k < QTD_NOTAS_HISTORICO; k++) {
  const eq = escolher(equipamentos);
  const abertura = HOJE - inteiro(5, 40);
  const cancelada = rnd() < 0.15;
  notas.push(
    novaNota(eq, sortearServico(new Set()), {
      Data_Abertura: abertura,
      Status: cancelada ? "Cancelada" : "Concluída",
      Equipe_Execucao: cancelada ? null : escolher(equipes).Nome,
      Data_Execucao: cancelada ? null : Math.min(HOJE - 1, abertura + inteiro(1, 10)),
    }),
  );
}

// --- gravação ---
const gravar = (nome, linhas) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), "Dados");
  XLSX.writeFile(wb, path.join(destino, nome));
};
mkdirSync(destino, { recursive: true });
gravar("equipamentos.xlsx", equipamentos);
gravar("notas.xlsx", notas);
gravar(
  "prioridades.xlsx",
  SERVICOS.map(([s, , prioridade, prazo]) => ({
    Tipo_Servico: s,
    Prioridade: prioridade,
    Prazo_Dias: prazo,
  })),
);
gravar(
  "tempos.xlsx",
  SERVICOS.map(([s, tempo]) => ({ Tipo_Servico: s, Tempo_Solucao_Min: tempo })),
);
gravar("equipes.xlsx", equipes);

// --- resumo ---
const pendentes = notas.filter((n) => n.Status === "Pendente" || n.Status === "Aberta");
const conta = (lista, chave) => {
  const c = {};
  for (const x of lista) c[chave(x)] = (c[chave(x)] ?? 0) + 1;
  return c;
};
console.log(`Gravado em ${destino}`);
console.log(
  `  ${equipamentos.length} equipamentos em ${new Set([...cidadeDoEquipamento.values()]).size} municípios`,
);
console.log(
  "  por região:",
  conta([...cidadeDoEquipamento.values()], (m) => m.regiao),
);
console.log(
  `  ${pendentes.length} notas pendentes (+${notas.length - pendentes.length} concluídas/canceladas)`,
);
console.log(
  "  pendentes por região:",
  conta(pendentes, (n) => cidadeDoEquipamento.get(n.ID_Equipamento).regiao),
);
console.log(
  "  pendentes por serviço:",
  conta(pendentes, (n) => n.Tipo_Servico),
);
console.log(
  `  ${equipes.length} equipes:`,
  conta(equipes, (e) => porNome.get(e.Nome.replace(/^Equipe | \d+$/g, "")).regiao),
);
