# Operação

1. Conclua o setup.
2. Configure e teste a Shopee.
3. Crie uma regra no Miner.
4. Aprove produtos.
5. Crie uma campanha.
6. Gere conteúdo pela fila e revise.
7. Gere voz/vídeo WebM e exporte ou use Publicar oficial.
8. Ative o robô de conversões.
9. Registre custos e confira o lucro.

## Central dos Robôs

A central consolida voz, vídeo, pacotes por canal, falhas e ações auditadas. Ela atualiza automaticamente a cada cinco segundos. O comando para localizar arquivos no Windows aceita somente caminhos dentro de `media/<perfil>` e `exports/<perfil>` do perfil ativo.

Uma operação ausente da central não deve ser presumida como concluída: confira o estado persistido, a fila e a mensagem de erro antes de repetir o trabalho.

TikTok e Instagram exigem vídeo final pronto. Todo canal exige um link ativo associado à mesma campanha, produto e canal. O pacote exportado leva `caption.txt`, `script.txt`, `link.txt`, `manifest.json` e as mídias prontas; a página própria também leva `index.html` com link patrocinado.

## Publicação oficial

- TikTok: salve `tiktok / access-token`, teste a integração, escolha a privacidade e confirme expressamente cada envio. O worker consulta o estado a cada 30 segundos até confirmar ou falhar.
- Instagram: salve `instagram / access-token` e `instagram / ig-user-id`. A publicação precisa de uma URL HTTPS pública com vídeo aceito pelo Reels.
- WhatsApp: salve `whatsapp / access-token`, `phone-number-id` e `group-id`; `api-version` é opcional. Somente grupos criados/acessíveis pelo Groups API oficial são aceitos.
- O modo Automático envia ao WhatsApp oficial. TikTok e Instagram permanecem sujeitos às confirmações e aos requisitos de mídia das próprias plataformas.

## Conversões

O botão consulta 30 dias. Após sucesso, o robô repete em 24 horas. Falhas aplicam retry e fila morta. Reexecuções atualizam por ID externo sem duplicar.

## Mineração recorrente

Quando a integração Shopee estiver validada como conectada, cada regra habilitada é verificada a cada minuto e executada no máximo uma vez a cada seis horas. Jobs pendentes, em execução ou aguardando retry impedem duplicidade. Uma falha também inicia o cooldown para evitar chamadas repetitivas à API.

## Travas de orçamento

O valor mensal definido no assistente e os limites cadastrados na campanha são verificados antes de uma chamada paga. Entram no cálculo apenas custos `CONFIRMED`, não demonstrativos e na moeda do perfil. O painel Financeiro mostra o consumo mensal. Se um limite mensal, da campanha, de geração ou diário tiver sido atingido, o robô falha de forma explícita e a fila registra a tentativa; ajuste o limite ou reconcilie os custos antes de tentar novamente.

## CSV financeiro

```csv
kind;amount;currency;externalId;orderId;status;occurredAt
COMMISSION;12,50;BRL;conv-001;pedido-001;CONFIRMED;2026-08-22
COST_OPERATIONAL;5,00;BRL;custo-001;;CONFIRMED;2026-08-22
```

Tipos: `SALE`, `COMMISSION`, `COST_AI`, `COST_VOICE`, `COST_VIDEO`, `COST_INFRASTRUCTURE`, `COST_OPERATIONAL`.

Estados: `PENDING`, `CONFIRMED`, `CANCELLED`, `REFUNDED`.

Lucro = comissão confirmada − custos confirmados. Venda bruta não é receita do afiliado.

## Dados locais

Em `%APPDATA%/jumper`: `jumper.db`, `vault/`, `logs/`, `media/` e `exports/`.

Backup executa checkpoint e integridade. Restauração valida e prepara a substituição para o próximo início.
