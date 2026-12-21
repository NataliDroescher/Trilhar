/**
 * Prepara scripts/base/municipios-rs.json, a base usada por scripts/gerar-cenario-rs.mjs:
 * os municípios do RS com a sede (lat/lng), a região da operação, o porte aproximado e o
 * contorno simplificado (para sortear pontos em terra, dentro do município).
 *
 *   node scripts/preparar-municipios-rs.mjs
 *
 * Fontes (dados públicos, baixados do GitHub):
 *  - contornos: malha municipal do IBGE em GeoJSON, repositório tbrugz/geodata-br;
 *  - sedes: kelvins/municipios-brasileiros (coordenadas da sede de cada município).
 * Guaíba, Lagoa dos Patos e Lagoa Mirim ficam fora dos contornos do IBGE, então um ponto
 * dentro de um contorno já não cai nessas águas.
 * Só precisa rodar de novo se quiser atualizar a base; o JSON gerado fica no repositório.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destino = path.join(raiz, "scripts", "base", "municipios-rs.json");

const URL_MALHA =
  "https://raw.githubusercontent.com/tbrugz/geodata-br/master/geojson/geojs-43-mun.json";
const URL_SEDES =
  "https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/municipios.csv";

/**
 * Porte (habitantes, arredondado, Censo 2022 aproximado) das maiores cidades. As demais
 * recebem PORTE_PADRAO. Só serve para dar mais equipamentos às cidades grandes.
 */
const PORTE = {
  "Porto Alegre": 1332000,
  "Caxias do Sul": 463000,
  Canoas: 348000,
  Pelotas: 326000,
  "Santa Maria": 272000,
  Gravataí: 265000,
  "Novo Hamburgo": 228000,
  Viamão: 224000,
  "São Leopoldo": 217000,
  "Passo Fundo": 206000,
  "Rio Grande": 192000,
  Alvorada: 187000,
  Cachoeirinha: 136000,
  "Santa Cruz do Sul": 133000,
  "Sapucaia do Sul": 132000,
  "Bento Gonçalves": 123000,
  Bagé: 118000,
  Uruguaiana: 117000,
  Erechim: 106000,
  Lajeado: 94000,
  Guaíba: 93000,
  "Sant'Ana do Livramento": 84000,
  Ijuí: 83000,
  "Cachoeira do Sul": 80000,
  Sapiranga: 77000,
  "Santa Rosa": 77000,
  Esteio: 76000,
  "Santo Ângelo": 76000,
  Alegrete: 72000,
  "Venâncio Aires": 71000,
  Farroupilha: 70000,
  Montenegro: 65000,
  Vacaria: 64000,
  "Capão da Canoa": 63000,
  "Campo Bom": 62000,
  Camaquã: 62000,
  Carazinho: 61000,
  "Cruz Alta": 59000,
  "São Borja": 59000,
  "São Gabriel": 58000,
  Parobé: 57000,
  Tramandaí: 54000,
  Taquara: 53000,
  "Estância Velha": 51000,
  Canguçu: 49000,
  Santiago: 49000,
  Canela: 48000,
  Osório: 47000,
  Marau: 45000,
  "Santo Antônio da Patrulha": 43000,
  Panambi: 43000,
  Torres: 41000,
  Gramado: 40000,
  "Eldorado do Sul": 39000,
  Estrela: 35000,
  Charqueadas: 35000,
  "Palmeira das Missões": 33000,
  "Frederico Westphalen": 32000,
  "Dois Irmãos": 32000,
  Teutônia: 33000,
  "Lagoa Vermelha": 28000,
  "Três Passos": 24000,
  "Nova Prata": 27000,
  "Flores da Cunha": 31000,
  Garibaldi: 34000,
  Igrejinha: 37000,
  Rolante: 20000,
  "São Luiz Gonzaga": 34000,
  "Três de Maio": 24000,
  Soledade: 31000,
  Encantado: 23000,
  "Rio Pardo": 37000,
  Candelária: 31000,
  "São Sepé": 24000,
  "Dom Pedrito": 38000,
  "Rosário do Sul": 39000,
  "Santa Vitória do Palmar": 29000,
  Jaguarão: 26000,
  "São Lourenço do Sul": 42000,
  Itaqui: 36000,
  Quaraí: 22000,
  "Caçapava do Sul": 33000,
  Veranópolis: 26000,
  "Nova Santa Rita": 30000,
  Portão: 37000,
  Sarandi: 23000,
  "Getúlio Vargas": 16000,
  Tapejara: 23000,
  "Não-Me-Toque": 17000,
  Espumoso: 15000,
  Horizontina: 19000,
  "Júlio de Castilhos": 19000,
  "Arroio do Sal": 12000,
  Cidreira: 17000,
  Imbé: 26000,
  "Xangri-lá": 17000,
  "Balneário Pinhal": 14000,
  Triunfo: 30000,
  "São Jerônimo": 24000,
  "Bom Jesus": 12000,
  "São Francisco de Paula": 22000,
};
const PORTE_PADRAO = 7000;

/**
 * Região da operação pela posição da sede (aproximação das mesorregiões do IBGE):
 *  - "metropolitana": Grande Porto Alegre, Vale do Sinos/Caí/Paranhana, Litoral Norte e Camaquã;
 *  - "norte": Serra, Planalto, Alto Uruguai, Missões e Noroeste;
 *  - "centro": Região Central e Vales do Taquari/Rio Pardo;
 *  - "sul": Sul, Campanha e Fronteira Oeste.
 */
function regiao(lat, lng) {
  if (lat < -30.6 || (lng < -54.8 && lat < -28.9)) return "sul";
  if (lng > -51.95 && lat < -29.45) return "metropolitana";
  if (lat >= -29.45) return "norte";
  return "centro";
}

/** Douglas–Peucker num anel fechado (tolerância em graus): divide no ponto mais distante do início. */
function simplificar(anel, tol) {
  if (anel.length <= 8) return anel;
  const [x0, y0] = anel[0];
  let meio = 1;
  for (let i = 1; i < anel.length - 1; i++)
    if (
      Math.hypot(anel[i][0] - x0, anel[i][1] - y0) >
      Math.hypot(anel[meio][0] - x0, anel[meio][1] - y0)
    )
      meio = i;
  return [
    ...simplificarTrecho(anel.slice(0, meio + 1), tol).slice(0, -1),
    ...simplificarTrecho(anel.slice(meio), tol),
  ];
}

function simplificarTrecho(anel, tol) {
  const manter = new Uint8Array(anel.length);
  manter[0] = manter[anel.length - 1] = 1;
  const pilha = [[0, anel.length - 1]];
  while (pilha.length) {
    const [a, b] = pilha.pop();
    const [ax, ay] = anel[a];
    const [bx, by] = anel[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    let maior = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = anel[i];
      const d = Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
      if (d > maior) [maior, idx] = [d, i];
    }
    if (maior > tol) {
      manter[idx] = 1;
      pilha.push([a, idx], [idx, b]);
    }
  }
  return anel.filter((_, i) => manter[i]);
}

const semAcento = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const [malha, csv] = await Promise.all([
  fetch(URL_MALHA).then((r) => r.json()),
  fetch(URL_SEDES).then((r) => r.text()),
]);

const sedes = new Map();
for (const linha of csv.trim().split("\n").slice(1)) {
  const [codigo, nome, lat, lng, , uf] = linha.split(",");
  if (uf === "43") sedes.set(codigo, { nome, lat: +lat, lng: +lng });
}

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const municipios = [];
for (const f of malha.features) {
  const codigo = f.properties.id;
  const sede = sedes.get(codigo);
  if (!sede) throw new Error(`Sem sede para ${codigo} ${f.properties.name}`);
  const aneis = f.geometry.coordinates.map((anel) =>
    simplificar(anel, 0.002).map(([x, y]) => [r4(x), r4(y)]),
  );
  municipios.push({
    codigo,
    nome: sede.nome,
    lat: sede.lat,
    lng: sede.lng,
    regiao: regiao(sede.lat, sede.lng),
    porte: PORTE[sede.nome] ?? PORTE_PADRAO,
    contorno: aneis,
  });
}
const conhecidos = new Set(municipios.map((m) => m.nome));
for (const nome of Object.keys(PORTE))
  if (!conhecidos.has(nome)) throw new Error(`Porte de município inexistente: ${nome}`);
municipios.sort((a, b) => semAcento(a.nome).localeCompare(semAcento(b.nome)));

mkdirSync(path.dirname(destino), { recursive: true });
writeFileSync(destino, JSON.stringify({ fonte: [URL_MALHA, URL_SEDES], municipios }));
const porRegiao = {};
for (const m of municipios) porRegiao[m.regiao] = (porRegiao[m.regiao] ?? 0) + 1;
console.log(`Gravado ${destino}: ${municipios.length} municípios`, porRegiao);
