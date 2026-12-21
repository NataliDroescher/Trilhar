# Roadmap — Trilhar

Programação e roteirização de notas de serviço para equipes de campo (CPFL RGE, RS).
Atualizado em 2026-12-21.

## Feito

- [x] Leitura de planilhas Excel (pasta ou arquivos), cruzamento e Diagnóstico de dados
- [x] Mapa com marcadores por prioridade, cluster, filtros e seleção (Ctrl/Shift, retângulo, polígono, lista)
- [x] Equipes (planilha + cadastro manual), atribuição manual com reotimização, travas e arrastar e soltar
- [x] Fase 1–2: motor de programação (restrições duras, objetivos suaves, perfis) e colunas opcionais nas planilhas
- [x] Fase 3: tempo de viagem real (linha reta, OpenRouteService, OSRM) com cache, ajustes e áreas desenhadas no mapa
- [x] Fase 4: clima (Open-Meteo), regras e reagendamento por risco
- [x] Fase 5: SLA dinâmico, reserva para urgências e estabilidade ao reotimizar
- [x] Rotas de equipes diferentes nunca se cruzam (regiões convexas por equipe)
- [x] Clima da operação: termografia/ultrassom barrados acima de 30% de chance de chuva, avisos de chuva forte
- [x] Vias fechadas: mapa de interdições do RS (KML), desvio real pelo ORS, replanejar durante o dia
- [x] Uma equipe por cidade (ou por bairro nas cidades marcadas) no dia
- [x] Exportação Excel, impressão/PDF, salvar/abrir programações (no navegador)
- [x] Fase 7: programação de vários dias (botão "Vários dias")
  - cada dia é programado com as regras normais (sem cruzamento, cidade/bairro exclusivo, clima do dia, SLA do dia)
  - o que não cabe num dia passa para o seguinte e disputa pela prioridade normal
  - nota barrada pelo clima vai sozinha para o próximo dia bom, sem passar na frente de nota mais urgente
  - cada dia é salvo como uma programação; o primeiro fica na tela
  - notas com várias equipes juntas: não existem na operação (confirmado), não implementado

## Próximos passos

- [ ] Banco de dados e login (multiusuário, essencial para o SaaS)
- [ ] Feriados e folgas por equipe na programação de vários dias (o motor já aceita `equipesDoDia`)
- [ ] Notas que chegam no meio da semana: reprogramar os dias seguintes mantendo o que já foi enviado
- [ ] Alertas oficiais do INMET no município
- [ ] Licença comercial da previsão do tempo
- [ ] Deploy (hoje roda na máquina do planejador)
- [ ] Integração com o SAP (hoje as notas vêm de Excel)
