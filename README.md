<p align="center"><img src="public/marca/trilhar-logo.png" alt="Trilhar" width="280"></p>

# Trilhar

**Mais controle. Mais fluxo. Mais resultado.**


Trilhar é um SaaS de programação de notas de serviço (ordens de serviço) para equipes de campo.
Trata a programação como um problema de roteirização de técnicos com janelas de tempo
(Technician Routing and Scheduling Problem): restrições duras que nunca são violadas e
objetivos suaves com pesos configuráveis.

## Rodando localmente

```sh
npm install
cp .env.example .env   # opcional: chave do ORS / URL do OSRM
npm run local          # uso diário: gera a versão empacotada e abre em http://localhost:3000
npm run dev            # desenvolvimento (recarrega ao editar o código)
npm test               # testes (vitest)
```

**Uso diário: prefira `npm run local`.** O modo `dev` carrega centenas de arquivos separados; se o
Wi-Fi oscilar enquanto a página carrega, o navegador cancela os carregamentos (`ERR_NETWORK_CHANGED`)
e a tela não abre. A versão empacotada carrega poucos arquivos, é mais rápida em máquinas com pouca
memória e as fontes ficam dentro do projeto (sem Google Fonts). Depois de mudar o código, rode
`npm run local` de novo. Sem internet, o app abre, mas o fundo do mapa (OpenStreetMap), as distâncias
reais (ORS) e o clima ficam indisponíveis — o roteiro cai para linha reta.

Variáveis de ambiente: veja [.env.example](.env.example). Nenhum segredo fica no código;
o servidor lê o `.env` local ao iniciar. O alvo de deploy é definido por `NITRO_PRESET`
(padrão `node-server`). Nesta fase o app roda na máquina do planejador, **sem login**:
programações e cadastros ficam no navegador (`src/lib/persistence/programacoes.ts` define
o contrato para ligar um banco depois).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `src/lib/scheduling/` | Motor de programação (restrições, objetivos, perfis, solvers) |
| `src/lib/routing/` | Regras originais (prioridade / menor roteiro), distância e métricas |
| `src/lib/travel/` | Tempo de viagem: provedores, matriz em blocos, cache, ajustes |
| `src/server/` | Código só de servidor (chaves de API, cache em disco) |
| `src/lib/excel/` | Leitura das planilhas e montagem das visitas |
| `src/store/` | Estado da tela (zustand, rascunho no localStorage) |
| `src/components/app/` | Interface (mapa Leaflet, painéis, diálogos, `cadastros/`) |
| `docker/osrm/` | OSRM autohospedado (opcional) |
| `src/test/` | Testes unitários, de cenário e de caracterização |

## Motor de programação

```
programar({ paradas, equipes, fixas, cfg, dist }) → { rotas, naoAtendidas, custos, alertas }
```

### Restrições duras (`src/lib/scheduling/restricoes/`, uma por arquivo)

Se uma nota não couber sem violar, ela fica **sem atribuição, com o motivo** e o detalhe
por equipe (ex.: "Equipe Alfa: falta ELETRICA nível 3 (tem 2)").

| Código | Regra |
|---|---|
| HABILIDADE | Equipe tem cada habilidade exigida no nível mínimo |
| JANELA | Serviço começa (ou termina, se "até conclusão") dentro da janela da nota |
| JORNADA | Deslocamento + serviço + espera ≤ jornada + hora extra permitida |
| INTERVALO | O almoço cabe na faixa definida para a equipe |
| MATERIAL | Estoque da equipe cobre os materiais da rota (estoque não informado = não controlado) |
| CLIMA | Previsão respeita os limites do serviço (sem previsão: `climaSemPrevisao`, padrão "permitir") |
| DEPENDENCIA | Nota B só começa depois que A termina (mesmo em equipes diferentes) |
| RAIO | Distância da base ≤ raio máximo da equipe (padrão 90 km, só ida) |
| REGIAO | A nota só vai para a equipe dona da região em que está (rotas sem cruzamento, ver abaixo) |
| KM / SERVICOS | Limites de KM e de serviços por equipe |
| ACESSO | Destino dentro de um bloqueio cadastrado, no horário da viagem |
| SINCRONISMO | Notas que exigem 2+ equipes ficam para atribuição manual (modelo pronto; motor na Fase 7) |

### Objetivos suaves (`objetivos.ts`) e perfis (`perfis.ts`)

Objetivos: atender o máximo (ponderado pela prioridade), prioridade cedo no dia, menor
deslocamento, menos hora extra, equilíbrio de carga, horário preferido do cliente, evitar
equipe superqualificada e estabilidade do plano ao reotimizar. Cada perfil combina os objetivos por **soma ponderada** ou em
**ordem lexicográfica**; os pesos não ficam fixos no código (perfil "Otimizado" aceita pesos
na tela, e perfis por cliente podem ser validados com `esquemaPerfil`).

| Perfil | Estratégia |
|---|---|
| Por prioridade | Regra original + validação das restrições novas |
| Por menor roteiro | Regra original + validação das restrições novas |
| Otimizado (pesos) | Inserção por arrependimento (regret-2) + busca local |

Desde 2026-12-01 os três perfis trabalham dentro das regiões descritas abaixo; o resultado do
motor foi regravado em `src/test/lib/legado.snapshot.test.ts` (a distribuição original por base
mais próxima continua congelada lá, só como referência).

### Rotas de equipes diferentes nunca se cruzam (regra rígida)

Vale no modo linha reta e no modo rota pelas ruas, acima do equilíbrio de carga e da distância
total. Qualquer equipe pode atender qualquer local (dentro do raio máximo).

1. **Divisão em regiões convexas** (`regioes.ts`). Se a rota de cada equipe (base + paradas)
   fica dentro de uma região convexa só dela, as rotas não se cruzam.
   - Bases diferentes: **diagrama de potência** — a nota vai para a base que minimiza
     dist² − peso. Os pesos são ajustados até equilibrar a carga (critério e tolerância em
     Configurações), sem a base de uma equipe sair da própria região. Nota na região de uma
     equipe que não a alcança (raio): a fronteira de uma vizinha que alcança é ampliada; se não
     der, fica "sem equipe" com o motivo.
   - Mesma base: **sweep angular** — fatias contíguas por ângulo, cortando no maior vazio entre
     notas, cada setor com menos de 180°. Notas no mesmo ângulo ou endereço ficam juntas.
2. **Rotas**: cada perfil monta as rotas com cada nota só na equipe da sua região; a ordem de
   visita usa a heurística atual + 2-opt (prioridades e janelas continuam valendo).
3. **Validação final** (`semCruzamento.ts`): teste de orientação com colineares; desfaz
   auto-cruzamentos (2-opt), repara contatos entre equipes (2-opt* e troca de parada) e tenta
   encaixar notas sem equipe em outra equipe só se não criar contato. O que sobrar vira
   **conflito** — erro claro com equipes, notas e o ponto marcado no mapa; nunca em silêncio.
   Encostar só no ponto da base comum não conta.
4. **Modo ruas** (`cruzamentoRuas.ts`): depois de programar, as polilinhas reais são comparadas.
   Cruzamento é proibido (tenta: mover a nota da fronteira, reordenar, deslocar a fronteira e
   regerar só as duas rotas); trecho compartilhado na mesma rua é permitido e listado.

No mapa, o botão **Regiões das equipes** mostra a área de cada equipe; o aviso de conflito aparece
sozinho quando há cruzamento. Parâmetros em Configurações: critério de equilíbrio (tempo, notas,
distância), tolerância (padrão 15%), raio máximo (padrão 90 km) e máximo de tentativas de reparo
(padrão 50).

### Uma equipe por cidade no dia (exclusividade de cidade/bairro)

Regra da operação (`territorio.ts`), ligada por padrão em Configurações:

- duas equipes nunca atendem a **mesma cidade** no mesmo dia; nas cidades marcadas em
  Configurações → "Cidades divididas por bairro" (ex.: Porto Alegre, Caxias do Sul), a regra é
  por **bairro**: equipes diferentes dividem a cidade, nunca o bairro;
- sair da mesma base e passar pela mesma avenida a caminho é permitido: conta só o lugar onde a
  nota é **atendida**;
- as equipes não têm cidade fixa: o dono de cada cidade/bairro é escolhido a cada programação
  (a equipe cuja região já concentra mais carga ali, P1 pesando mais; travadas e o que já foi
  atendido no dia têm preferência);
- se a dona não comporta a nota, ela fica **sem atender** ("Cidade/bairro de outra equipe") —
  nunca vai para outra equipe; a conferência final tira de rota qualquer violação;
- equipe que fica sem nenhuma nota gera **aviso** (na prévia e no painel de roteiros).

Cidade e bairro vêm da coordenada do equipamento (`src/lib/territorio/`, `src/server/territorio.ts`):
municípios pela malha gratuita do **IBGE** (API de malhas, guardada em `.cache/territorio/`);
bairros pela "Malha de Bairros (Censo 2022)" do IBGE quando convertida para GeoJSON
(`BAIRROS_GEOJSON`), senão pelo **OpenStreetMap** (Nominatim, 1 consulta/s, cada ponto guardado).
Equipamento sem cidade conhecida não entra na regra.

### Robustez do roteiro

- **SLA dinâmico** (`sla.ts`, perfil Otimizado): prioridade efetiva = prioridade cadastrada − bônus
  pela folga entre o fim do dia programado e o prazo da nota (`Data_Limite` ou abertura +
  `Prazo_Dias`). Faixas padrão: vence até o dia/vencida −2,5; até 1 dia −1,5; até 3 dias −1; até
  7 dias −0,5 — editáveis na tela. Ex.: P3 que vence amanhã (1,5) passa à frente de P2 folgada; entre
  vencidas a ordem cadastrada se mantém (P1 vencida −1,5 à frente de P3 vencida 0,5). Os perfis
  "Por prioridade" e "Por menor roteiro" não usam o SLA, para manter o comportamento original.
- **Reserva para urgências**: % da jornada que o planejamento não ocupa (vale para todos os perfis;
  padrão 0). O cartão da equipe mostra o limite já descontado.
- **Estabilidade ao reotimizar**: com rotas já montadas, a opção "Manter o plano atual" faz o perfil
  Otimizado penalizar cada nota que muda de equipe ou sai do plano (objetivo "Estabilidade do plano",
  peso padrão 5). Travas continuam sendo a forma de fixar notas de vez.
- **P1 sempre primeiro** (ordem estrita, `ordemEstrita.ts`): opção do diálogo de roteirização para
  qualquer perfil. Na rota, todas as P1 antes das P2, depois P3…; dentro da mesma prioridade, o menor
  trajeto. Nunca passa da jornada nem de outra restrição dura: o que não cabe sai (a menos
  prioritária primeiro), tenta outra equipe e, se não couber, fica sem atribuição com o motivo.
- **Roteirizar uma região marcada no mapa** (`roteirizarRegiao.ts`): marque com retângulo, polígono
  ou Ctrl+clique e use "Roteirizar seleção" na barra do mapa. Escolha quantas equipes atendem
  (padrão: todas as ativas; com K, ficam as K que mais alcançam a seleção). Os equipamentos são
  divididos em regiões (rotas sem cruzar), da maior para a menor prioridade (P1 primeiro), sem
  passar da jornada; o que já estava roteirizado é mantido e o plano inteiro é conferido. O resultado entra como **prévia**: edite se
  precisar e **Confirmar**, ou **Descartar** para voltar exatamente ao plano anterior.
- **Atribuição manual fora dos limites**: atribuir, mover ou reordenar à mão pode passar da jornada,
  KM, serviços ou outra restrição — o sistema deixa, mas avisa (aviso na tela e destaque no cartão
  da equipe). A roteirização automática nunca passa.
- Prioridade alta mais cedo no dia e "atender o máximo prioritário" quando falta capacidade são
  objetivos do motor desde a Fase 2.

### Escolha do solver

Avaliamos Timefold Solver (JVM) e Google OR-Tools (C++/Python/Java/.NET). Nenhum roda no
navegador nem em edge workers, e a stack é TypeScript; adotar qualquer um exigiria um
serviço separado. Para o porte atual (centenas de notas, dezenas de equipes) a heurística
própria resolve em menos de 1 s. A camada de restrições e objetivos é independente do
solver (`motor/solver.ts`): quando o porte exigir, a recomendação é um `Solver` que chama
um microserviço Python com OR-Tools (Apache 2.0, suporta janelas, habilidades via veículos
permitidos, precedência e penalidades), validando a resposta com as mesmas restrições.

## Tempo de viagem (custo zero)

`TravelTimeProvider` (`src/lib/travel/`) devolve a matriz de km e minutos entre os pontos do
dia. Provedores, escolhidos em **Cadastros → Deslocamento**:

| Provedor | Configuração | Limites |
|---|---|---|
| Linha reta × fator | nenhuma (padrão) | — |
| OpenRouteService | `ORS_API_KEY` (plano gratuito em account.heigit.org); endpoint `api.heigit.org/openrouteservice` (`ORS_URL_BASE`) — o domínio antigo `api.openrouteservice.org` foi desligado em 28/09/2026 | ~500 matrizes/dia, 40/min, até 3.500 pares por requisição — confira no painel da sua conta e ajuste `ORS_MATRIZ_*` |
| OSRM autohospedado | `OSRM_URL` (ver `docker/osrm/`) | sem cota; `--max-table-size` do servidor |

- A matriz é pedida em blocos que respeitam o limite por requisição e só para os pares que
  faltam no cache. O cache é por par de pontos e fica no disco do servidor
  (`.cache/viagem/`) e no navegador; a cota diária consumida do ORS também é persistida.
- Sem trânsito em tempo real, o tempo-base não muda com o horário. O horário entra nos
  **ajustes** cadastrados pelo planejador: multiplicadores por faixa de horário, dia e
  região; bloqueios e lentidões com período; zonas de risco; folga extra para SLA apertado.
- Se o provedor falhar ou a cota acabar, o app avisa e usa linha reta nos pares que faltam.
- **Não use servidores públicos de demonstração** (ex.: router.project-osrm.org) em produção.
- Dados de mapa e rotas: **© OpenStreetMap contributors** (crédito exibido no mapa e nos cadastros).

### Configuração pela tela (Cadastros → Deslocamento)

- **OpenRouteService**: "Configurar OpenRouteService" → crie a chave gratuita em account.heigit.org
  (único passo fora do app) → cole a chave → "Testar e salvar". O app faz uma consulta real,
  grava `ORS_API_KEY` e `TRAVEL_PROVIDER=ors` no `.env` e já passa a usar o ORS, sem reiniciar.
- **OSRM**: "Configurar OSRM" oferece (A) conectar a um OSRM existente pela URL, ou (B) o
  assistente local, que verifica Docker, memória e disco e então baixa o mapa (Porto Alegre,
  ~25 MB, ou Região Sul, ~430 MB), roda `osrm-extract/partition/customize`, sobe o container e
  grava `OSRM_URL` no `.env`, mostrando o progresso. Requer Docker Desktop instalado e aberto
  (instalação manual: precisa de administrador, WSL2 e reinício) e, de preferência, 8 GB de RAM.
- Por segurança, gravar o `.env` e acionar o Docker pela tela só funciona acessando o app por
  `localhost`. Em servidor, configure as variáveis de ambiente (ou `PERMITIR_CONFIG_REMOTA=true`,
  não recomendado).

### OSRM local (opcional)

```powershell
cd docker/osrm
.\preparar.ps1          # baixa o mapa da Região Sul (Geofabrik) e pré-processa
docker compose up -d     # servidor em http://localhost:5000
```

Depois, no `.env`: `OSRM_URL=http://localhost:5000` (e, se quiser como padrão, `TRAVEL_PROVIDER=osrm`).

## Clima

`WeatherProvider` (`src/lib/weather/`) devolve a previsão hora a hora por local. Primeiro
provedor: **Open-Meteo** (sem chave), consultado pelo servidor.

> ⚠️ **Uso comercial — resolver antes de cobrar clientes.** A API pública do Open-Meteo é
> gratuita **apenas para uso não comercial** (~10.000 chamadas/dia, 5.000/hora, 600/minuto; cada
> local conta como uma chamada). Opções: plano comercial (`OPEN_METEO_URL` =
> `https://customer-api.open-meteo.com` e `OPEN_METEO_API_KEY`) ou instância própria do
> Open-Meteo (open source). Trocar de provedor = implementar `WeatherProvider`.

- **Cache por área e hora**: a previsão é guardada por célula (~11 km, `WEATHER_CELULA_GRAUS`) e
  dia, com as 24 horas, em `.cache/clima/`. Dias futuros são renovados após `WEATHER_CACHE_HORAS`
  (padrão 3 h); dias passados não expiram. Só são consultadas áreas com notas que têm limite
  climático, e vários locais vão numa única requisição.
- **Regra**: nota com limite climático só é agendada em horário cuja previsão respeite o limite.
  O motor espera a melhora dentro do dia (respeitando janela e jornada); se não houver horário,
  a nota fica sem atribuição com motivo "Restrição climática" e a hora/limite violado.
  Sem previsão, segue a opção em Cadastros → Clima (padrão: permitir).
- **Risco em notas já agendadas**: quando a previsão muda, "Roteiros por equipe" mostra as notas em
  risco e propõe um reagendamento que só mexe nelas (as demais não mudam de equipe nem de ordem).
  O planejador aplica ou descarta; as aplicadas contam como "reagendadas por clima".
- **Evidência na execução**: o clima no local e momento da execução fica em
  `dados/evidencias-clima.json` (servidor). Com horário (ex.: enviado pelo futuro app da equipe
  via `registrarClimaExecucaoFn`) guarda a hora; só com a data (planilha) guarda o pior caso do
  dia. A API cobre até ~3 meses para trás.
- **Termografia e ultrassom** (pelo nome do tipo de serviço): nenhuma chuva. Chance de chuva
  acima de **30%** no horário bloqueia; de 1% a 30% a nota sai com **aviso de chance de chuva**.
  Os demais serviços saem mesmo com chuva forte. O limite pode ser mudado por tipo em
  Cadastros → Tipos de serviço ("Chance de chuva máx.").
- **Alerta de chuva intensa** (qualquer serviço, não bloqueia): "Atenção" com ≥ 10 mm/h e chance
  ≥ 60% no horário; "Alerta" com ≥ 20 mm/h ou ≥ 50 mm no dia (nível amarelo do INMET).
  Aparece em "Roteiros por equipe". A previsão passa a ser consultada para todas as visitas.
- **Próximo dia bom**: nota barrada pelo clima mostra o primeiro dia dos próximos 7 com horário
  aceitável (Open-Meteo, uma chamada por área cobre o período). Ela continua pendente e entra
  na programação daquele dia pela prioridade normal.
- Dados de tempo: Open-Meteo.com (CC BY 4.0).

## Vias fechadas

- **Leitura automática**: o servidor lê o mapa público de rodovias com alteração de fluxo do RS
  (Google My Maps alimentado por DAER, PRF, DNIT, EGR e Brigada Militar) em KML, ao abrir e a
  cada 15 minutos (`BLOQUEIOS_KML_URL`, `nenhum` desliga). Pontos viram áreas de 300 m, linhas
  viram faixas de 60 m; "liberado" é ignorado, "parcial/meia pista/pare e siga" vira lentidão.
  Os bloqueios automáticos são trocados a cada leitura; os cadastrados à mão ficam.
- **Desvio real**: trechos das rotas que atravessam um bloqueio são recalculados pelo
  OpenRouteService com `avoid_polygons` (gratuito, `ORS_API_KEY`); tempo, km e alertas passam a
  usar a rota de verdade, e o traçado no mapa contorna a área. O OSRM não aceita áreas a evitar:
  com ele, o desvio usa o ORS se houver chave, senão a estimativa em minutos do bloqueio.
- **Replanejar durante o dia**: em "Roteiros por equipe", quando a programação é de hoje,
  "Replanejar a partir de agora" mantém o que já foi feito (pela linha do tempo), recomeça cada
  equipe de onde ela está e refaz o resto com as vias, o clima e as cidades já atendidas no dia.

## Tela de despacho

- **Menu lateral**: Despacho, Equipes, Clima e vias, Planilhas e Cadastros. Salvar, abrir, exportar
  e programar vários dias ficam em **Mais**, no cabeçalho.
- **Três áreas**: notas à esquerda, mapa e programação por horário no centro, detalhes à direita.
  Todas mudam de tamanho e podem ser recolhidas. No centro dá para trocar entre Mapa, Cronograma e
  Grade (os cartões completos de cada equipe).
- **Arrastar** uma nota da lista, ou um bloco da programação, para a linha de uma equipe atribui a
  nota a ela. Se a nota faz parte da seleção, vai a seleção inteira. **Desfazer** volta uma mudança
  de roteiro por vez.
- **Precisa de você**: P1 sem equipe, equipes com conflito e notas com chuva; clicar mostra quais.
- **Comparar** mostra lado a lado as duas opções geradas pelo otimizador.
- **Aprovar programação**: o resultado do otimizador é uma sugestão até ser aprovado. Rotas que se
  cruzam ou duas equipes na mesma cidade/bairro impedem a aprovação; limite de jornada, KM ou
  serviços apenas avisa. Mudar o roteiro ou a data depois derruba a aprovação.

## Cadastros (item "Cadastros" no menu lateral)

- **Equipes**: habilidades e níveis, início e duração da jornada, almoço, hora extra, raio, estoque.
  Valores editados aqui têm precedência sobre a planilha.
- **Tipos de serviço**: habilidades, materiais, limites climáticos e equipes simultâneas.
- **Deslocamento**: provedor, folga de SLA, multiplicadores de horário, bloqueios/lentidões e
  zonas de risco. As áreas são desenhadas no mapa (círculo, polígono ou via) e aparecem nele.
- **Clima**: provedor e aviso de uso não comercial, política sem previsão, previsão do dia e
  registro do clima das notas executadas.

## Planilhas

As cinco planilhas originais continuam iguais. As colunas abaixo são **opcionais**;
sem elas o comportamento é o de antes. Listas usam `CODIGO:valor; CODIGO2:valor`.

**tempos.xlsx** (requisitos por tipo de serviço): `Habilidades` (ex.: `ELETRICA:3; PODA:1`),
`Materiais` (ex.: `FUSIVEL:2`), `Chuva_Max_mmh`, `Vento_Max_kmh`, `Rajada_Max_kmh`,
`Sem_Tempestade` (S/N), `Temp_Min_C`, `Temp_Max_C`, `Equipes_Necessarias`.

**notas.xlsx**: `Janela_Inicio`, `Janela_Fim` (HH:MM), `Janela_Ate_Conclusao` (S/N),
`Preferencia_Inicio`, `Preferencia_Fim`, `Depende_De` (IDs de notas), `Data_Limite`.
Notas do mesmo equipamento com janelas que não se cruzam viram visitas separadas (`EQ#2`).

**equipes.xlsx**: `Habilidades`, `Inicio_Jornada`, `Almoco_Inicio`, `Almoco_Fim`,
`Almoco_Min`, `Hora_Extra_Max_Min`, `Raio_Max_Km`, `Estoque`, `Max_Servicos`, `Km_Max`,
`Regiao`, `Divisao` (as duas últimas são só para a visualização "Por região" do painel esquerdo).

## Decisões e limitações

- **Lovable removido** (nov/2026): build com `vite.config.ts` próprio. Login e Supabase do
  Lovable Cloud também foram removidos; programações e cadastros ficam no navegador até
  haver um banco próprio.
- **Bloqueio de via**: sem a geometria real da rota, "o trajeto atravessa a área" é estimado
  pelo segmento reto entre os pontos (amostrado a cada ~200 m). Bloqueio com destino dentro
  da área é exato.
- **Regras originais com distância real**: os perfis "Por prioridade" e "Por menor roteiro"
  usam o km da matriz e a velocidade média internamente; o resultado é depois validado com os
  tempos reais da matriz e os ajustes (o que violar sai e é reinserido onde couber).
- **Clima**: previsão por área de ~11 km (não por endereço exato) e reagendamento só dentro do
  mesmo dia; empurrar para outros dias é a Fase 7 (multi-dia).
- Requisitos de notas do mesmo equipamento são somados numa visita só (união das
  habilidades); se nenhuma equipe tiver todas, a visita fica sem atribuição com o motivo.
- Cadastros e programações salvas ficam no `localStorage` do navegador: limpar os dados do
  navegador apaga tudo. A troca por banco é a próxima decisão de infraestrutura.
- Atribuição obrigatória "© OpenStreetMap contributors" onde houver mapa/rotas.

## Identidade visual

Logo e símbolo em `public/marca/` (`trilhar-logo.png`, `trilhar-simbolo.png`); ícones do navegador e
do app em `public/` (`favicon.ico`, `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`,
`icon-512.png`, `site.webmanifest`). Cores: azul-marinho `#052546`, verde-azulado `#0B96A6`, verde
`#2EAD6B` (tokens `--header`, `--primary`, `--signal` em `src/styles.css`). As cores de prioridade e de
equipe no mapa não mudam com a marca.
