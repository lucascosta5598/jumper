# Etapa 1 — Fundação desktop

Status: concluída e validada em 22/08/2026.

## Critérios atendidos

- instância única; a segunda execução foca a janela existente;
- janela isolada, sem Node no renderer, com sandbox e navegação externa bloqueada;
- política CSP para desenvolvimento e produção;
- estado e maximização da janela persistidos atomicamente;
- lifecycle marker para detectar encerramento inesperado;
- logs JSON locais com remoção automática de campos sensíveis;
- IPC com origem validada e payloads validados por Zod;
- SQLite com migrations versionadas, WAL, foreign keys, índices e integrity check;
- backup com checkpoint, verificação de integridade e escrita temporária;
- restauração preparada para o próximo início, preservando cópia anterior;
- tela acessível para inicialização e falha recuperável;
- artefatos compilados removidos do código-fonte e TypeScript configurado com `noEmit`.

## Evidências

- TypeScript: aprovado;
- testes: 11 aprovados em 5 arquivos;
- build React/Electron: aprovado;
- smoke test: aplicativo iniciou, migrou o banco e gravou log de sucesso;
- instância única: segunda execução encerrou e trouxe a primeira ao foco;
- banco local encontrado e aberto em `%APPDATA%/jumper/jumper.db`.

## Limite desta etapa

Esta etapa torna o contêiner desktop confiável. Ela ainda não implementa contas externas nem robôs de marketplace/distribuição. O próximo bloco é perfis, configurações e cofre real de credenciais do Windows.
