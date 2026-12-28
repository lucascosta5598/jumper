# Arquitetura

Electron compartilha TypeScript entre interface e núcleo, fornece `safeStorage` no Windows e empacotamento NSIS. O renderer não recebe Node.js.

```text
React renderer (sandbox + CSP)
        │ preload mínimo / IPC com Zod
Electron main ── serviços ── adapters oficiais/locais
        │             │               │
    safeStorage    Drizzle ORM    Shopee / OpenAI
        │             │               │
   Windows DPAPI   SQLite WAL      exportadores
```

## Limites

- `src/`: interface, sem disco, banco ou credenciais diretos.
- `electron/`: ciclo de vida, IPC, diálogos, protocolo e segurança.
- `core/domain/`: tipos e estados.
- `core/engines/`: CSV, score e regras determinísticas.
- `core/adapters/`: integrações substituíveis.
- `core/services/`: casos de uso, escopo por perfil e auditoria.
- `core/queue/`: jobs, retry exponencial, dead letter e recuperação.
- `core/db/`: Drizzle, migrações e integridade.

## Fluxo

```text
Oferta → Score → aprovação → link → campanha → conteúdo → revisão
→ voz/vídeo WebM → exportação → clique → conversão → lucro
```

Todos os registros operacionais são isolados por `profile_id`. Arquivos de mídia ficam fora do SQLite.

## Robôs persistentes

`MINER_RUN`, `CONTENT_GENERATE`, `VOICE_GENERATE`, `VIDEO_PROJECT`, `DISTRIBUTE` e `SHOPEE_SYNC_CONVERSIONS` possuem agendamento, tentativas, trava, erro sanitizado, cancelamento e retry manual. Uma sincronização Shopee bem-sucedida agenda a seguinte em 24 horas.

As dez migrações cobrem perfis, referências de credenciais, produtos, ofertas, campanhas, conteúdos, links, cliques, mineração, mídia, distribuição, jobs e financeiro.
