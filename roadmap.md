# Roadmap — Roteirizador de Notas

- [x] Planilhas de exemplo (Campinas-SP) em public/exemplo e Files
- [x] Leitura da pasta/arquivos, cruzamento e Diagnóstico de dados
- [x] Mapa com marcadores por prioridade, cluster, popups, filtros e seleção (Ctrl/Shift, retângulo, polígono, lista)
- [x] Cadastro/seleção de equipes (planilha + manual)
- [x] Atribuição manual com reotimização, alertas e travas; arrastar e soltar
- [x] Roteirização automática (prioridade, clusterização, vizinho mais próximo + 2-opt, limites, não atendidas)
- [x] Rotas no mapa, exportação Excel, impressão/PDF, salvar/abrir programação (login)
- [ ] Testar salvar/abrir com uma conta real (aguardando primeiro cadastro de usuário)
- [ ] Futuro: trocar linha reta por OSRM (estrutura pronta em src/lib/routing/distance.ts)
- [ ] Novo layout: barra de ações, filtros à esquerda, mapa à direita, listagem redimensionável/recolhível abaixo
- [ ] Listagem "Por equipe" (cartões, arrastar entre equipes), "Por nota" (tabela ordenável, seleção, não atendidas) e "Executadas"
- [ ] Integração mapa ↔ lista (foco, destaque, seleção, filtros incluindo equipe)
- [ ] Notas executadas: leitura da planilha + interruptor "Mostrar executadas no mapa" (marcador cinza)
