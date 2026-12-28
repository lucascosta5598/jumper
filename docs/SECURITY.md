# Segurança

- `contextIsolation`, sandbox, sem Node no renderer e `webSecurity` ativo.
- IPC valida origem e payloads.
- CSP de produção restringe recursos.
- DPAPI obrigatório; sem proteção, segredos não são gravados.
- Logs e erros removem campos sensíveis.
- Redirects exigem HTTPS e hosts permitidos.
- Visitantes usam HMAC/hash; user-agent bruto não é persistido.
- Bots e repetição de cliques são excluídos.
- Eventos financeiros têm isolamento e deduplicação.
- Backup não inclui o cofre.

Riscos restantes: assinatura do executável, teste vivo das APIs, proteção de infraestrutura pública e responsabilidade sobre pacotes depois da exportação.
