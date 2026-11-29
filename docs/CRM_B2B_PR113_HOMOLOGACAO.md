# PR 113 — Homologação CRM B2B

Ambiente isolado, banco de teste, usuários vendedores distintos e gestor. Não alterar SW v140 nem produção antes de validar.

| Critério | Procedimento | Aceite |
|---|---|---|
| Persistência | Mover card desktop, editar etapa no celular, salvar, verificar confirmação de sync e recarregar; testar rejeição CPQ e perda sem motivo | Etapa e histórico servidor corretos; rejeição não é apresentada como sucesso |
| Indicadores | Comparar IDs distintos, somas em centavos, filtros, fechados e notas fiscais por data | Sem duplicação; previsão e faturamento separados; sem dados financeiros para perfis restritos |
| Carteira | Entrar como vendedores A e B e gestor; tentar leitura, alteração e exclusão por ID, busca global, cliente compartilhado e tarefa vinculada | 403 para escrita indevida e ausência de registros alheios nas respostas |
| Semáforo | Contatos reais em 3/4/6/7 dias, visita não realizada, ausência de histórico e tarefa sem data; concluir e reagendar | Estado correto sem contar abertura ou movimento como interação |
| Hoje | Criar ação no CRM, editar data no Hoje, concluir, recarregar em ambos; verificar uma ação por oportunidade e sincronização em dois dispositivos | Sem duplicação nem retorno fantasma |
| UI e Render | Desktop e celular real; scroll horizontal somente no quadro, alternativa por formulário; validar login, /health, SHA do deploy, atualização online e offline/online com SW v140 | Sem sobreposição, versão atual carregada; produção Live somente após aceite |

Pendências: testes autenticados com dados reais controlados, confirmação de sincronização/rejeição na UI, revisão dos endpoints de busca direta, motivos de perda estruturados, drawer e múltiplos contatos. Não declarar aceite integral apenas com CI geral. Não misturar com demais PRs.
