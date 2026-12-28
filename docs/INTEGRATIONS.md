# Integrações

| Integração | Implementação | Limite |
|---|---|---|
| Shopee | GraphQL oficial: produtos, short link e conversões paginadas | exige `app-id` e `secret` habilitados |
| Conteúdo | gerador local versionado, claims e variantes | sem IA externa por padrão |
| Voz | OpenAI `gpt-4o-mini-tts`, MP3 e disclosure | exige `ai / api-key`; custo requer reconciliação |
| Vídeo | WebM 9:16 pelo MediaRecorder do Electron, storyboard SVG e projeto JSON | MP4 exige conversão opcional |
| TikTok | pacote de exportação | postagem direta exige API aprovada |
| Instagram | pacote de exportação | exige Meta Graph API e conta elegível |
| WhatsApp | pacote de exportação | Cloud API exige consentimento/templates |
| Página própria | `index.html` estático | hospedagem/HTTPS externos |

Credenciais são criptografadas pelo usuário atual do Windows; o SQLite guarda apenas referências.

O Jumper não automatiza login, não captura cookies, não contorna CAPTCHA, não faz scraping e não fabrica conversões ou publicações.

Fontes oficiais:

- <https://open-api.affiliate.shopee.com.br/explorer/v2>
- <https://help.shopee.com.br/portal/10/article/124094-Programa-de-Afiliados-da-Shopee-Termos-e-Condi%C3%A7%C3%B5es>
- <https://developers.openai.com/api/docs/guides/text-to-speech>
