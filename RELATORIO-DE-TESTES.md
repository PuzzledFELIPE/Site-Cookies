# Relatório de Testes — Cookies Artesanais

- **Commit avaliado:** `<hash-do-commit>` (ex.: `73bfc74`)
- **Data da revisão:** `<AAAA-MM-DD>`
- **Ambiente local:** Node.js `<versão>` / `<SO>`
- **Ambiente publicado:** `https://site-cookies-five.vercel.app` (Vercel serverless)

## 1. Verificações automatizadas

| Comando | Status | Observações |
| --- | --- | --- |
| `npm run check` | `[ ] Pass / [ ] Fail` | `<resumo da saída>` |
| `npm test` | `[ ] Pass / [ ] Fail` | `<total de testes e duração>` |

- Concorrência e rate limit (5 aceitos + 2 com HTTP `429`): `[preencher]`
- Corrida de idempotência (`201` + `200`, mesma referência): `[preencher]`

## 2. Testes pós-deploy na Vercel

- `GET /api/healthz` retorna `{"status":"ok"}`: `[ ]`
- `GET /api/products` carrega catálogo corretamente: `[ ]`
- `POST /api/orders` aceita `Origin` de produção e rejeita origem diferente: `[ ]`
- Cabeçalhos `Cache-Control: no-store` e `HSTS`: `[ ]`
- Observação sobre rate limit/idempotência em memória: `[registrar comportamento observado]`

## 3. Regressões e checklist manual (incluindo commit `73bfc74`)

- Abertura da mensagem no WhatsApp (desktop e mobile): `[ ]`
- Fallback *Abrir WhatsApp para enviar* com bloqueio de aba/popup: `[ ]`
- Limite de 20 itens por sabor e restauração apenas de IDs/quantidades no `sessionStorage`: `[ ]`
- Validação de telefone (10/11 dígitos), rejeição de 12 dígitos e `<script>`, normalização de quebras de linha no nome: `[ ]`
- Navegação por teclado, ARIA e `prefers-reduced-motion`: `[ ]`

## 4. Pendências e riscos conhecidos

- `[listar qualquer falha aberta ou limitação aceita, ex.: estado volátil em serverless]`