![Jumper](capa.png)

# Jumper

Aplicativo de Windows para marketing de afiliados: encontra ofertas, organiza campanhas, prepara conteúdo para revisão humana e calcula o lucro real das comissões.

**Situação:** MVP, sem contas reais conectadas · **Tecnologias:** Electron, React, TypeScript, SQLite, Drizzle, Zod, Vitest

![Produtos](imagens/produtos.png)

<table><tr><td><img src="imagens/visao-geral.png" alt="Visão geral"></td><td><img src="imagens/integracoes.png" alt="Integrações"></td></tr></table>

Telas com dados de exemplo.

## O que faz

- Cadastro e importação de produtos por CSV, com nota calculada por regra explicada na tela.
- Campanhas nos modos manual, assistido e automático, com limite de gasto antes de qualquer chamada paga.
- Fila que sobrevive a reinício, com novas tentativas e recuperação de falhas.
- Vídeo vertical gerado no próprio computador.
- Links rastreados, com cliques anônimos e filtro de robôs.
- Vendas, comissões, custos e lucro.
- Credenciais no cofre do Windows. Nada de senha no código.

## Limites

- Shopee, TikTok, Instagram e WhatsApp dependem de credenciais e aprovação de cada plataforma. A ligação está escrita e testada com respostas simuladas, não com contas reais.
- O instalador não tem assinatura digital.

## Rodar

Precisa de Windows e Node.js 22 ou mais novo.

```powershell
npm install
npm run dev
```

Conferir (66 testes):

```powershell
npm run lint
npm test
npm run build
```

## Organização

| Pasta | Conteúdo |
|---|---|
| `core/` | Regras, banco, filas e integrações |
| `electron/` | Processo principal e ponte segura com a tela |
| `src/` | Interface em React |
| `tests/` | Testes automatizados |
| `docs/` | Arquitetura, segurança e operação |

## Minha parte

Defini as regras do produto, conduzi o desenvolvimento e testei. O código foi escrito com apoio de Claude Code e Codex.
