/**
 * Gera um cenário fictício do Rio Grande do Sul para simular a operação perto da realidade:
 * os 140 equipamentos do exemplo + 1.000 equipamentos novos espalhados pelo estado, notas com
 * os serviços da operação (lista SERVICOS) e 34 equipes (Equipe1 … Equipe34), uma por região.
 *
 *   node scripts/gerar-simulacao-rs.mjs            → grava em dados/simulacao-rs/
 *   node scripts/gerar-simulacao-rs.mjs <pasta>    → grava em outra pasta
 *
 * Semente fixa: rodar de novo gera exatamente os mesmos dados.
 * Os pontos ficam a poucos km do centro de municípios reais (dentro da área urbana/rural
 * próxima), para não cair em lagoas ou no mar. Nomes, endereços e notas são fictícios.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destino = path.resolve(process.argv[2] ?? path.join(raiz, "dados", "simulacao-rs"));
const NOVOS = 1000;

// --- aleatório reproduzível (mulberry32) ---
let semente = 20261130;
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
function sortearPeso(lista, peso) {
  const total = lista.reduce((s, x) => s + peso(x), 0);
  let r = rnd() * total;
  for (const x of lista) if ((r -= peso(x)) <= 0) return x;
  return lista[lista.length - 1];
}

/**
 * Municípios usados como âncora: [nome, lat, lng, peso, raio em graus].
 * Peso ≈ porte (mais equipamentos nas cidades maiores). Raio menor no litoral e à beira
 * do Guaíba / Lagoa dos Patos para os pontos não caírem na água.
 */
const MUNICIPIOS = [
  // Região Metropolitana
  ["Porto Alegre", -30.06, -51.17, 6, 0.035],
  ["Canoas", -29.92, -51.17, 3, 0.02],
  ["Gravataí", -29.94, -50.99, 3, 0.03],
  ["Viamão", -30.08, -51.02, 3, 0.03],
  ["Novo Hamburgo", -29.68, -51.13, 3, 0.02],
  ["São Leopoldo", -29.76, -51.15, 2, 0.02],
  ["Alvorada", -29.99, -51.08, 2, 0.015],
  ["Cachoeirinha", -29.95, -51.09, 2, 0.012],
  ["Sapucaia do Sul", -29.83, -51.15, 1, 0.012],
  ["Esteio", -29.86, -51.18, 1, 0.01],
  ["Guaíba", -30.11, -51.33, 1, 0.012],
  ["Montenegro", -29.69, -51.46, 1, 0.02],
  ["Taquara", -29.65, -50.78, 1, 0.02],
  ["Santo Antônio da Patrulha", -29.82, -50.52, 1, 0.02],
  ["Charqueadas", -29.96, -51.63, 1, 0.012],
  ["São Jerônimo", -29.96, -51.72, 1, 0.015],
  ["Triunfo", -29.94, -51.72, 1, 0.01],
  // Serra
  ["Caxias do Sul", -29.17, -51.18, 5, 0.035],
  ["Bento Gonçalves", -29.17, -51.52, 2, 0.02],
  ["Farroupilha", -29.22, -51.35, 1, 0.015],
  ["Garibaldi", -29.26, -51.53, 1, 0.012],
  ["Flores da Cunha", -29.03, -51.18, 1, 0.015],
  ["Canela", -29.36, -50.81, 1, 0.015],
  ["Gramado", -29.38, -50.87, 1, 0.015],
  ["Vacaria", -28.51, -50.93, 2, 0.025],
  ["Nova Prata", -28.78, -51.61, 1, 0.015],
  ["Veranópolis", -28.94, -51.55, 1, 0.015],
  ["São Francisco de Paula", -29.45, -50.58, 1, 0.02],
  ["Bom Jesus", -28.67, -50.43, 1, 0.02],
  ["Lagoa Vermelha", -28.21, -51.53, 1, 0.02],
  // Litoral Norte
  ["Osório", -29.89, -50.27, 1, 0.012],
  ["Tramandaí", -29.985, -50.14, 1, 0.008],
  ["Capão da Canoa", -29.75, -50.02, 1, 0.008],
  ["Torres", -29.335, -49.74, 1, 0.008],
  // Sul
  ["Pelotas", -31.76, -52.35, 5, 0.03],
  ["Rio Grande", -32.05, -52.12, 3, 0.015],
  ["Canguçu", -31.4, -52.68, 1, 0.02],
  ["São Lourenço do Sul", -31.365, -51.985, 1, 0.008],
  ["Camaquã", -30.85, -51.81, 1, 0.025],
  ["Jaguarão", -32.56, -53.38, 1, 0.012],
  ["Arroio Grande", -32.24, -53.09, 1, 0.012],
  ["Santa Vitória do Palmar", -33.52, -53.37, 1, 0.012],
  ["Piratini", -31.45, -53.1, 1, 0.015],
  // Campanha
  ["Bagé", -31.33, -54.1, 3, 0.03],
  ["Dom Pedrito", -30.98, -54.67, 1, 0.02],
  ["Santana do Livramento", -30.89, -55.53, 2, 0.025],
  ["Rosário do Sul", -30.26, -54.91, 1, 0.015],
  ["São Gabriel", -30.34, -54.32, 1, 0.02],
  ["Caçapava do Sul", -30.51, -53.49, 1, 0.015],
  ["Lavras do Sul", -30.81, -53.89, 1, 0.012],
  ["Pinheiro Machado", -31.58, -53.38, 1, 0.012],
  ["Candiota", -31.56, -53.68, 1, 0.015],
  // Fronteira Oeste
  ["Uruguaiana", -29.76, -57.08, 3, 0.025],
  ["Alegrete", -29.78, -55.79, 2, 0.025],
  ["São Borja", -28.66, -55.99, 2, 0.02],
  ["Itaqui", -29.13, -56.54, 1, 0.015],
  ["Quaraí", -30.39, -56.44, 1, 0.012],
  ["Manoel Viana", -29.59, -55.48, 1, 0.012],
  ["São Francisco de Assis", -29.55, -55.13, 1, 0.012],
  // Região Central
  ["Santa Maria", -29.69, -53.81, 5, 0.035],
  ["Cachoeira do Sul", -30.04, -52.89, 2, 0.02],
  ["São Sepé", -30.16, -53.57, 1, 0.012],
  ["Santiago", -29.19, -54.87, 1, 0.02],
  ["Júlio de Castilhos", -29.23, -53.68, 1, 0.015],
  ["Restinga Sêca", -29.81, -53.38, 1, 0.012],
  ["Agudo", -29.64, -53.25, 1, 0.012],
  ["São Pedro do Sul", -29.62, -54.18, 1, 0.012],
  ["Faxinal do Soturno", -29.58, -53.45, 1, 0.01],
  // Vales (Taquari e Rio Pardo)
  ["Lajeado", -29.46, -51.97, 2, 0.02],
  ["Estrela", -29.5, -51.95, 1, 0.012],
  ["Teutônia", -29.45, -51.81, 1, 0.012],
  ["Encantado", -29.24, -51.87, 1, 0.012],
  ["Santa Cruz do Sul", -29.72, -52.43, 3, 0.025],
  ["Venâncio Aires", -29.61, -52.19, 2, 0.02],
  ["Rio Pardo", -29.99, -52.38, 1, 0.015],
  ["Candelária", -29.67, -52.79, 1, 0.015],
  ["Sobradinho", -29.42, -53.03, 1, 0.012],
  // Missões e Noroeste
  ["Santo Ângelo", -28.3, -54.26, 2, 0.025],
  ["São Luiz Gonzaga", -28.41, -54.96, 1, 0.02],
  ["Santa Rosa", -27.87, -54.48, 2, 0.025],
  ["Ijuí", -28.39, -53.91, 2, 0.025],
  ["Cruz Alta", -28.64, -53.61, 2, 0.025],
  ["Três Passos", -27.46, -53.93, 1, 0.015],
  ["Horizontina", -27.63, -54.31, 1, 0.012],
  ["Santo Cristo", -27.83, -54.66, 1, 0.012],
  ["Cerro Largo", -28.15, -54.74, 1, 0.012],
  ["Panambi", -28.29, -53.5, 1, 0.015],
  ["Giruá", -28.03, -54.35, 1, 0.012],
  ["Três de Maio", -27.78, -54.24, 1, 0.012],
  // Norte / Planalto
  ["Passo Fundo", -28.26, -52.41, 4, 0.03],
  ["Carazinho", -28.28, -52.79, 2, 0.02],
  ["Erechim", -27.63, -52.27, 2, 0.025],
  ["Marau", -28.45, -52.2, 1, 0.015],
  ["Soledade", -28.83, -52.51, 1, 0.015],
  ["Frederico Westphalen", -27.36, -53.39, 1, 0.015],
  ["Palmeira das Missões", -27.9, -53.31, 1, 0.02],
  ["Getúlio Vargas", -27.89, -52.23, 1, 0.012],
  ["Sarandi", -27.94, -52.92, 1, 0.012],
  ["Nonoai", -27.36, -52.77, 1, 0.012],
  ["Tapejara", -28.07, -52.01, 1, 0.012],
  ["Espumoso", -28.73, -52.85, 1, 0.012],
  ["Não-Me-Toque", -28.46, -52.82, 1, 0.012],
];

/** 34 bases, uma por região: [município-sede, km máximo do dia]. Rurais rodam mais. */
const BASES = [
  ["Porto Alegre", 120],
  ["Novo Hamburgo", 120],
  ["Gravataí", 150],
  ["Caxias do Sul", 150],
  ["Bento Gonçalves", 180],
  ["Vacaria", 250],
  ["Osório", 200],
  ["Torres", 200],
  ["Pelotas", 180],
  ["Rio Grande", 200],
  ["Canguçu", 250],
  ["Jaguarão", 250],
  ["Camaquã", 220],
  ["Bagé", 250],
  ["Santana do Livramento", 280],
  ["São Gabriel", 250],
  ["Uruguaiana", 280],
  ["Alegrete", 280],
  ["São Borja", 280],
  ["Santa Maria", 180],
  ["Cachoeira do Sul", 220],
  ["Santiago", 250],
  ["Lajeado", 180],
  ["Santa Cruz do Sul", 180],
  ["Santo Ângelo", 250],
  ["Santa Rosa", 250],
  ["Ijuí", 220],
  ["Cruz Alta", 250],
  ["Três Passos", 250],
  ["Passo Fundo", 180],
  ["Erechim", 220],
  ["Frederico Westphalen", 250],
  ["Soledade", 250],
  ["São Francisco de Paula", 250],
];

/** Região e divisão fictícias: [região, divisão, números das equipes]. */
const DIVISOES = [
  ["DRM", "Divisão Metropolitana", [1, 2, 3]],
  ["DRM", "Divisão Serra", [4, 5, 6]],
  ["DRM", "Divisão Litoral", [7, 8, 34]],
  ["DRM", "Divisão Vales", [23, 24]],
  ["DRF", "Divisão Sul", [9, 10, 11, 12, 13]],
  ["DRF", "Divisão Campanha", [14, 15, 16]],
  ["DRF", "Divisão Fronteira Oeste", [17, 18, 19, 22]],
  ["DRF", "Divisão Centro", [20, 21]],
  ["DRF", "Divisão Missões", [25, 26, 27, 28, 29]],
  ["DRF", "Divisão Planalto", [30, 31, 32, 33]],
];

const TIPOS_EQUIPAMENTO = [
  ["Poste", 5],
  ["Transformador", 4],
  ["Medidor", 4],
  ["Chave seccionadora", 2],
  ["Religador", 1],
  ["Banco de capacitores", 1],
];
/**
 * Serviços: [nome, tempo de solução (min), prioridade, prazo (dias), frequência relativa].
 * O tempo de montar a cena NÃO entra aqui: é configurado no app ("Montar a cena", padrão
 * 20 min) e somado uma vez por equipamento visitado, mesmo que ele tenha várias notas.
 * Prazo por prioridade: P1 no dia, P2 1 dia, P3 3, P4 5, P5 7, P6 15.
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
  ["Ultrassom", 60, 6, 15, 6],
  ["Termovisão", 60, 6, 15, 6],
  ["Kaffa", 30, 3, 3, 6],
];
const RUAS = ["Rua", "Av.", "Estrada", "Travessa", "Rodovia"];
const NOMES_RUA = [
  "das Flores",
  "dos Andradas",
  "Brasil",
  "Independência",
  "Farroupilha",
  "XV de Novembro",
  "Sete de Setembro",
  "Bento Gonçalves",
  "Júlio de Castilhos",
  "Borges de Medeiros",
  "Santos Dumont",
  "dos Imigrantes",
  "da Colônia",
  "do Comércio",
  "São José",
  "Rio Branco",
  "Osvaldo Aranha",
  "Getúlio Vargas",
  "Tiradentes",
  "Marechal Floriano",
  "da Estação",
  "General Câmara",
  "Venâncio Aires",
  "Ernesto Alves",
  "Duque de Caxias",
];
const BAIRROS = [
  "Centro",
  "Vila Nova",
  "São José",
  "Industrial",
  "Primavera",
  "Bela Vista",
  "Santa Teresa",
  "Interior",
  "Linha Nova",
  "Boa Vista",
  "Progresso",
  "Jardim América",
];

const ler = (nome) => {
  const wb = XLSX.read(readFileSync(path.join(raiz, "public", "exemplo", nome)));
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null });
};
const gravar = (nome, linhas) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), "Dados");
  XLSX.writeFile(wb, path.join(destino, nome));
};
const ponto = (lat, lng, raio) => {
  // distribuição uniforme no disco (raio em graus; longitude corrigida pela latitude)
  const r = raio * Math.sqrt(rnd());
  const a = rnd() * 2 * Math.PI;
  return {
    lat: +(lat + r * Math.sin(a)).toFixed(6),
    lng: +(lng + (r * Math.cos(a)) / Math.cos((lat * Math.PI) / 180)).toFixed(6),
  };
};

// --- equipamentos ---
const equipamentos = ler("equipamentos.xlsx");
let numEq = equipamentos.length;
const HOJE = 46356; // 30/11/2026 (número de série do Excel)

for (let k = 0; k < NOVOS; k++) {
  const [cidade, lat, lng, , raio] = sortearPeso(MUNICIPIOS, (m) => m[3]);
  const p = ponto(lat, lng, raio);
  const [tipo] = sortearPeso(TIPOS_EQUIPAMENTO, (t) => t[1]);
  const id = `EQ${String(++numEq).padStart(4, "0")}`;
  equipamentos.push({
    ID_Equipamento: id,
    Descricao: `${tipo} ${inteiro(100, 999)}`,
    Endereco: `${escolher(RUAS)} ${escolher(NOMES_RUA)}, ${inteiro(10, 2999)} - ${escolher(BAIRROS)}, ${cidade} - RS`,
    Latitude: p.lat,
    Longitude: p.lng,
  });
}

// --- notas: todos os equipamentos (os 140 do exemplo também) com os serviços acima ---
// 1 a 3 notas por equipamento, sem repetir o serviço no mesmo equipamento.
const notas = [];
let numNota = 0;
for (const eq of equipamentos) {
  const qtd = sortearPeso([1, 2, 3], (n) => ({ 1: 55, 2: 30, 3: 15 })[n]);
  const usados = new Set();
  for (let j = 0; j < qtd; j++) {
    const [servico] = sortearPeso(
      SERVICOS.filter(([s]) => !usados.has(s)),
      (s) => s[4],
    );
    usados.add(servico);
    notas.push({
      ID_Nota: `NT${String(++numNota).padStart(5, "0")}`,
      ID_Equipamento: eq.ID_Equipamento,
      Tipo_Servico: servico,
      Data_Abertura: HOJE - inteiro(0, 25),
      Status: rnd() < 0.6 ? "Pendente" : "Aberta",
      Equipe_Execucao: null,
      Data_Execucao: null,
    });
  }
}

// --- equipes: uma base por região, perto do centro do município-sede ---
const porNome = new Map(MUNICIPIOS.map((m) => [m[0], m]));
const equipes = BASES.map(([cidade, kmMax], i) => {
  const m = porNome.get(cidade);
  if (!m) throw new Error(`Base sem município cadastrado: ${cidade}`);
  const b = ponto(m[1], m[2], Math.min(m[4], 0.008));
  const [regiao, divisao] = DIVISOES.find(([, , ns]) => ns.includes(i + 1)) ?? [null, null];
  return {
    ID_Equipe: `EQP${String(i + 1).padStart(2, "0")}`,
    Nome: `Equipe${i + 1}`,
    Base_Latitude: b.lat,
    Base_Longitude: b.lng,
    Jornada_Horas: 8,
    Max_Servicos: 10,
    KM_Max: kmMax,
    Cidade_Base: cidade,
    Regiao: regiao,
    Divisao: divisao,
  };
});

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
console.log(
  `Gravado em ${destino}: ${equipamentos.length} equipamentos, ${notas.length} notas, ${equipes.length} equipes.`,
);
