# Auditoria de conclusão do MVP

Data da auditoria: 2026-08-22.

Esta matriz separa código executável, integração que depende de credencial e capacidade que depende de infraestrutura externa. Nenhum item externo é contado como validado sem teste vivo.

| Bloco | Estado | Evidência | Teste vivo pendente |
|---|---|---|---|
| Desktop Windows | Implementado | Electron, React, TypeScript, Vite, NSIS x64 e ícone próprio | instalar em uma segunda máquina Windows |
| Banco local | Implementado | SQLite/Drizzle, WAL, 10 migrações, integridade e isolamento por perfil | não |
| Perfis e configuração | Implementado | perfil ativo, settings, assistente inicial e estados de integração | validação guiada com o usuário |
| Cofre de credenciais | Implementado | `safeStorage`/DPAPI; recusa gravação sem proteção | gravar as credenciais reais do usuário |
| Product Engine | Implementado | cadastro, CSV, normalização, qualidade, status e deduplicação | não |
| Offer Engine | Implementado | snapshots, variação de preço/estoque/comissão e validade | não |
| Jumper Score | Implementado | regra determinística com explicação e testes | calibrar pesos com dados reais |
| Shopee Product Robot | Implementado por API oficial | assinatura GraphQL, `productOfferV2`, paginação e normalização | credenciais Shopee habilitadas |
| Miner Robot | Implementado | regras persistentes, filtros, histórico e agendador recorrente de seis horas sem duplicidade, condicionado à conexão oficial | busca viva da Shopee |
| Affiliate/Link Engine | Implementado | `generateShortLink`, sub-IDs, links locais e estados | geração viva na Shopee |
| Tracking | Implementado localmente | slug, redirect HTTPS, clique anonimizado, anti-bot e deduplicação | domínio/HTTPS para uso público |
| Campaign Engine | Implementado | CRUD, transições, canais, modos Manual/Assistido/Automático e travas mensal, por campanha, geração e dia antes de chamadas pagas | reconciliar custos reais do provedor |
| Content/Prompt Robot | Implementado localmente | templates, variantes, claims, versionamento e disclosure | adapter de IA opcional não é necessário ao MVP |
| Voice Robot | Implementado por API oficial | OpenAI `gpt-4o-mini-tts`, MP3, estados e disclosure | chave OpenAI e custo real |
| Video Robot | Implementado localmente | WebM 9:16 VP9/Opus pelo MediaRecorder do Electron, narração incorporada, storyboard SVG e projeto JSON | conversão MP4 opcional depende de compositor/FFmpeg |
| Review Queue | Implementado | edição humana de cinco campos, versionamento, aprovação/rejeição e auditoria | não |
| Distribution Robots | Adapters oficiais implementados | exportação para quatro canais; TikTok Direct Post com consentimento/status; Instagram Content Publishing por URL pública; WhatsApp Cloud Groups; falhas persistidas | credenciais, escopos, contas elegíveis e publicações vivas |
| Filas persistentes | Implementado | agendamento, lock, retry exponencial, cancelamento, recuperação e dead letter | não |
| Conversões Shopee | Implementado por API oficial | `conversionReport`, paginação, deduplicação e recorrência em 24 h | credenciais e pedidos reais |
| Financeiro | Implementado | vendas, comissões, custos, status, CSV e lucro por comissão confirmada | reconciliação com extrato real |
| Analytics | Implementado | funil, série mensal, lucro e indicadores reais do banco | calibrar decisões com volume real |
| Logs e auditoria | Implementado | arquivo sanitizado, trilha persistente e Central dos Robôs isolada por perfil | não |
| Backup/restauração | Implementado | checkpoint, validação isolada, troca segura no reinício e rollback do SQLite/WAL/SHM testados no Windows | ensaio com dados do usuário |
| Health checks | Implementado | banco, armazenamento, cofre e integrações sem falso conectado | APIs reais |
| Segurança desktop | Implementado | sandbox, isolamento, CSP, IPC com Zod, navegação restrita | assinatura de código depende de certificado |
| Qualidade | Implementado | lint, typecheck, 66 testes, build, smoke WebM VP9/Opus e smoke do pacote | teste exploratório com dados reais |

## Resultado honesto

O MVP local está implementado e empacotável. Os robôs locais executam, inclusive renderização WebM. Shopee, OpenAI e publicadores sociais usam adapters oficiais, mas só podem ser declarados validados de ponta a ponta depois que o usuário inserir credenciais, conceder escopos e usar contas elegíveis. As travas de orçamento usam custos confirmados; tracking público, hospedagem de mídia para Instagram, conversão MP4 opcional e assinatura do instalador ainda dependem de infraestrutura externa.
