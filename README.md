# Roteirizador de Notas

SaaS de programação de notas de serviço (ordens de serviço) para equipes de campo.
Trata a programação como um problema de roteirização de técnicos com janelas de tempo
(Technician Routing and Scheduling Problem): restrições duras que nunca são violadas e
objetivos suaves com pesos configuráveis.

## Rodando localmente

```sh
npm install
cp .env.example .env   # preencha as variáveis do Supabase
npm run dev            # http://localhost:3000
npm test               # testes (vitest)
npm run build          # gera .output/ (servidor Node por padrão)
node .output/server/index.mjs
```

Variáveis de ambiente: veja [.env.example](.env.example). Nenhum segredo fica no código.
O alvo de deploy é definido por `NITRO_PRESET` (padrão `node-server`).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `src/lib/scheduling/` | Motor de programação (restrições, objetivos, perfis, solvers) |
| `src/lib/routing/` | Regras originais (prioridade / menor roteiro), distância e métricas |
| `src/lib/excel/` | Leitura das planilhas e montagem das visitas |
| `src/store/` | Estado da tela (zustand, rascunho no localStorage) |
| `src/components/app/` | Interface (mapa Leaflet, painéis, diálogos) |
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
| RAIO | Distância da base ≤ raio máximo da equipe |
| KM / SERVICOS | Limites de KM e de serviços por equipe |
| SINCRONISMO | Notas que exigem 2+ equipes ficam para atribuição manual (modelo pronto; motor na Fase 7) |

### Objetivos suaves (`objetivos.ts`) e perfis (`perfis.ts`)

Objetivos: atender o máximo (ponderado pela prioridade), prioridade cedo no dia, menor
deslocamento, menos hora extra, equilíbrio de carga, horário preferido do cliente, evitar
equipe superqualificada. Cada perfil combina os objetivos por **soma ponderada** ou em
**ordem lexicográfica**; os pesos não ficam fixos no código (perfil "Otimizado" aceita pesos
na tela, e perfis por cliente podem ser validados com `esquemaPerfil`).

| Perfil | Estratégia |
|---|---|
| Por prioridade | Regra original + validação das restrições novas |
| Por menor roteiro | Regra original + validação das restrições novas |
| Otimizado (pesos) | Inserção por arrependimento (regret-2) + busca local |

Os dois perfis originais produzem **exatamente** o mesmo resultado de antes quando as
planilhas não têm as colunas novas — garantido por `src/test/lib/legado.snapshot.test.ts`.

### Escolha do solver

Avaliamos Timefold Solver (JVM) e Google OR-Tools (C++/Python/Java/.NET). Nenhum roda no
navegador nem em edge workers, e a stack é TypeScript; adotar qualquer um exigiria um
serviço separado. Para o porte atual (centenas de notas, dezenas de equipes) a heurística
própria resolve em menos de 1 s. A camada de restrições e objetivos é independente do
solver (`motor/solver.ts`): quando o porte exigir, a recomendação é um `Solver` que chama
um microserviço Python com OR-Tools (Apache 2.0, suporta janelas, habilidades via veículos
permitidos, precedência e penalidades), validando a resposta com as mesmas restrições.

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
`Almoco_Min`, `Hora_Extra_Max_Min`, `Raio_Max_Km`, `Estoque`, `Max_Servicos`, `Km_Max`.

## Decisões e limitações

- **Lovable removido** (nov/2026): build com `vite.config.ts` próprio; login Google direto
  pelo Supabase (habilite o provedor no painel do Supabase).
- **Distância**: ainda linha reta × fator de correção, a velocidade média constante.
  Fase 3 traz OpenRouteService (plano gratuito) e OSRM/Valhalla autohospedado.
- **Clima**: a restrição existe, mas ainda não há provedor de previsão (Fase 4, Open-Meteo).
  > ⚠️ O Open-Meteo é gratuito **apenas para uso não comercial** (~10.000 chamadas/dia).
  > Antes de cobrar clientes, contratar o plano comercial ou hospedar instância própria.
- Requisitos de notas do mesmo equipamento são somados numa visita só (união das
  habilidades); se nenhuma equipe tiver todas, a visita fica sem atribuição com o motivo.
- Os atributos novos das equipes vêm da planilha e ainda não são salvos no banco junto
  com a programação (dependem da decisão sobre o banco de dados).
- Atribuição obrigatória "© OpenStreetMap contributors" onde houver mapa/rotas.
