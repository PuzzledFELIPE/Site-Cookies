# Relatório de análise, segurança e testes — Cookies Artesanais

**Data:** 21/12/2026  
**Resultado automatizado:** aprovado (`38/38` testes passando)  
**Integração:** link `wa.me` com mensagem pré-preenchida; nenhum envio automático

## Resumo dos comandos executados

| Comando | Antes | Depois |
|---|---|---|
| `npm.cmd test` | 24 testes passaram, 0 falharam | **38 testes passaram, 0 falharam** (14 novos testes) |
| `npm.cmd run check` | OK (arquivos de `src/` e `public/js/`) | OK (incluindo `node --check` em `test/*.test.js`) |
| `npm.cmd audit --audit-level=low` | 0 vulnerabilidades reportadas | 0 vulnerabilidades reportadas |

## Vulnerabilidades, bugs e inconsistências encontrados e corrigidos

### Segurança e confiabilidade (backend)

1. **Mapa de idempotência sem limite de memória (Risco Médio — DoS / OOM)** — `src/app.js`
   - *Problema:* `requestsByClient` possuía teto (`MAX_RATE_BUCKETS = 10000`) e limpeza periódica, mas `idempotency` crescia sem limite dentro da janela de 15 minutos e só era varrido quando um pedido válido passava na validação.
   - *Correção:* Adicionado teto `MAX_IDEMPOTENCY_ENTRIES = 10000` (configurável via `options.idempotencyCap` nos testes), limpeza periódica a cada 60 s com parada antecipada (*early break*, aproveitando a ordem FIFO de expiração) e resposta genérica HTTP `429` quando cheio.

2. **Chave de idempotência tratada de forma sensível a maiúsculas/minúsculas (Inconsistência Média)** — `src/app.js`
   - *Problema:* A validação regex aceitava UUID v4 com `/i`, mas o `Map` diferenciava maiúsculas e minúsculas, permitindo gerar dois números de pedido distintos para a mesma chave.
   - *Correção:* Normalização com `.toLowerCase()` antes de consultar ou gravar no `Map`.

3. **Parsing JSON executado globalmente antes de `Origin` e rate limit (Risco Médio — DoS leve)** — `src/app.js`
   - *Problema:* `express.json()` rodava para todas as rotas (inclusive `GET` e estáticos) e antes de `verifyOrigin`/`limitRequests` em `POST /api/orders`, permitindo forçar parsing de até 12 KB de payload de origens externas ou clientes já limitados.
   - *Correção:* O parser JSON agora roda exclusivamente em `POST /api/orders`, **depois** de `verifyOrigin` e `limitRequests`.

4. **Validação permissiva de `PUBLIC_ORIGIN` e `TRUST_PROXY_HOPS` e ausência de guarda para `Host` vazio (Risco Baixo/Médio)** — `src/app.js`
   - *Problema:* `PUBLIC_ORIGIN` só removia barra final (sem normalizar URL ou rejeitar valores inválidos); `TRUST_PROXY_HOPS` usava `Number.parseInt` (aceitando `'1abc'` como `1` ou ignorando silenciosamente valores inválidos); `req.get('host')` ausente gerava `'http://undefined'`.
   - *Correção:* Adicionados `parsePublicOrigin` (exige URL `http:`/`https:` válida e normaliza `.origin`) e `parseTrustProxyHops` (aceita apenas inteiro estrito entre `0` e `5`), além de rejeitar com `403` quando `Host` estiver ausente e `PUBLIC_ORIGIN` não estiver definido.

5. **Ausência de `Cache-Control: no-store` em respostas `403`/`429`/`404` da API e HTML 404 para rotas `/api/*` inexistentes (Risco Baixo)** — `src/app.js`
   - *Problema:* Rejeições de `verifyOrigin` (`403`), `limitRequests` (`429`) e rotas desconhecidas em `/api/*` não definiam `Cache-Control: no-store`; rotas desconhecidas devolviam HTML padrão do Express.
   - *Correção:* Middleware `app.use('/api', ...)` aplica `Cache-Control: no-store` em todas as respostas da API, e um handler final em `/api` devolve JSON `404` genérico.

6. **Erros de charset/encoding não suportados retornavam `500` em vez de `415` (Inconsistência Baixa)** — `src/app.js`
   - *Problema:* Requisições como `Content-Type: application/json; charset=utf-32` caíam no fallback `500`.
   - *Correção:* Tratamento explícito de `charset.unsupported`, `encoding.unsupported` e status `415` com resposta genérica.

7. **Cabeçalhos de segurança adicionais** — `src/app.js`
   - Adicionados `X-DNS-Prefetch-Control: off`, `Cross-Origin-Resource-Policy: same-origin` e `Cross-Origin-Opener-Policy: same-origin-allow-popups` (preserva a abertura do popup controlado para o WhatsApp).

8. **Aceitação silenciosa de caracteres arbitrários no campo `phone` (Risco Baixo/Médio)** — `src/orders.js` e `public/js/confirmation.js`
   - *Problema:* Como o telefone fazia apenas `.replace(/\D/g, '')`, entradas como `'11999991234<script>'`, `'11999991234abc'` ou `'11\n999991234'` eram aceitas após remoção dos caracteres extras. (A correção também capturou no novo teste que `\s` aceitaria `\n`!)
   - *Correção:* Validação estrita do formato bruto com `/^[\d ().\-]+$/` tanto no servidor quanto no cliente (aceita dígitos, espaço comum, parênteses, ponto e hífen; rejeita letras, `<script>`, quebras de linha e outros símbolos).

### Frontend e CSS

9. **Seletor DOM interpolado com ID de produto** — `public/js/app.js`
   - *Correção:* Substituído `querySelector(\`[data-product-id="${id}"]\`)` por busca direta via `dataset.productId`, mais guarda defensiva em `changeQuantity` e remoção da restrição hardcoded de exatamente 4 produtos (`length < 1` + checagem de integridade de todos os itens retornados).

10. **Consistência de validação e tratamento de `429` na confirmação** — `public/js/confirmation.js`
    - Adicionado `.normalize('NFC')` em `name` para alinhar ao servidor;
    - Mensagem específica e amigável ao usuário quando o servidor retorna `429` (em vez de orientar a checar a conexão);
    - Removido listener duplicado de `input` em `#customer-phone`;
    - Adicionado `focus()` em `#form-error` no ramo defensivo de carrinho vazio.

11. **Regras CSS sobrepostas/inconsistentes** — `public/css/styles.css`
    - *Problema:* Bloco solto de `.button-light` e `.fixed-cart-button` no início do arquivo era totalmente sobrescrito mais abaixo, deixando `.button-light` com `min-width: 240px` até no mobile; `<select>` não herdava `font: inherit` como `button` e `input`.
    - *Correção:* Regras de mobile movidas para `@media (max-width: 650px)` e `select` incluído em `button, input, select { font: inherit; }`.

### Qualidade dos testes (falso positivo corrigido + cobertura faltante)

12. **Teste de `__proto__` mascarado (Falso Positivo)** — `test/api.test.js`
    - *Problema:* O teste anterior enviava `workplace: "Loja Centro"`, que já é inválido independentemente de `__proto__`, então passaria mesmo se a proteção contra campos inesperados falhasse.
    - *Correção:* Alterado para `workplace: "GROB"` válido e expandido para cobrir `__proto__` no corpo raiz, em `items[0]` e em `customer`, além de validar que `({}).admin === undefined`.

13. **Novos testes adicionados (14 casos)**
    - `test/api.test.js`:
      - Chave de idempotência case-insensitive (maiúsculas/minúsculas).
      - Teto de entradas de idempotência em memória (`429` genérico ao lotar e reuso preservado).
      - Bloqueio de `Origin` externa (`403`) e rate limit (`429`) **antes** do parsing JSON.
      - Rejeição de charset não suportado (`415` com `no-store`, sem detalhes internos).
      - Cabeçalhos estritos, `X-Powered-By` ausente, `GET /api/healthz` e JSON `404` com `no-store` em `/api/*`.
      - Proteção contra exposição de dotfiles, configs, código-fonte e traversal (`/.env`, `/.env.example`, `/.gitignore`, `/.azure/project-plan.md`, `/package.json`, `/src/app.js`, `/%2e%2e/package.json`).
      - Normalização e validação de `PUBLIC_ORIGIN` e `TRUST_PROXY_HOPS`, além de `Origin` malformada.
      - Ignorar `X-Forwarded-For` e `X-Forwarded-Proto` forjados quando `TRUST_PROXY_HOPS=0`.
      - Expiração temporal real (com relógio simulado): rate limit após 10 min e idempotência após 15 min.
      - Honeypot preenchido com dados inválidos não vaza erros de validação nem ocupa chave de idempotência.
      - Entrega dos arquivos estáticos (`.css`, `.js`) com `Content-Type` esperado.
    - `test/orders.test.js`:
      - Rejeição de contrabando de caracteres/quebras de linha em `phone` e aceitação de formatos válidos com pontos/parênteses/hífen.
      - Tipos inválidos (`null`, array, string, número), `consent: 'true'`, limites do honeypot (ausente, `> 200`, apenas espaços), lista de itens vazia e maior que o catálogo, quantidades `-1`/`NaN`/`Infinity`/`null`, caracteres Unicode de controle/bidi (`\u202E`) e zero-width (`\u200B`), normalização NFC de acentos compostos e cálculo exato do total máximo do catálogo (`R$ 740,00` / `74000` centavos).
    - `test/whatsapp-link.test.js`:
      - Rejeição de `'__proto__'`, `'constructor'` e `null` como empresa.
      - Limite exato de `2000` caracteres e codificação segura de `&`, `#`, `+`, `?`, `%`, `<script>`, `javascript:` e emojis no parâmetro único `text`.

### Documentação atualizada

14. **`RELATORIO-DE-TESTES.md` desatualizado** — anteriormente citava `21` testes (o projeto já tinha `24` antes desta rodada) e regra antiga de `local de trabalho (2–100)` em vez da allowlist fixa (`GROB` e `A.C. Camargo`).
15. **`README.md` desalinhado com o comportamento de `\n`** — esclarecido que `<script>` e telefones inválidos são rejeitados, enquanto quebras de linha no nome são convertidas em espaço único (nunca criando linhas falsas nem interpretadas como HTML), além de documentar o teto e normalização da chave de idempotência.

## Pendências e observações não alteradas (fora do escopo crítico)

- **Arquivos de planejamento em `.azure/` desatualizados:** `.azure/project-plan.md`, `.azure/integration-plan.md` e `.azure/requirements.json` ainda descrevem a arquitetura anterior (Twilio SDK, Blob Storage, `workplace` texto livre 2–100 caracteres e ausência de dados pessoais em URL). Foram preservados sem edição por serem registros históricos do plano aprovado, mas vale atualizá-los caso a equipe use esses documentos como referência viva.
- **CSS legado sem uso em `public/css/styles.css`:** seletores `.order-dialog`, `.dialog-shell`, `.dialog-close`, `.dialog-intro` e `.dialog-payment-note` (linhas ~820–915) permanecem de uma versão anterior em modal/dialog e podem ser removidos em uma limpeza visual futura.
- **Verificação manual de navegador e WhatsApp:** não foi executada automação visual nesta rodada; recomenda-se validar em navegador móvel (390 px) a aparência do `<select>` (agora herdando Georgia) e do botão `.button-light` no banner, além de conferir o link `wa.me` sem tocar em **Enviar** durante QA.
- **Risco arquitetural conhecido (mantido):** conforme já documentado no `README.md`, `privacidade.html` e `confirmacao.html`, o fluxo `wa.me` coloca nome, telefone, empresa e pedido na URL `?text=` (exposta no histórico do navegador e processada pela Meta/WhatsApp) e mantém os números de destino públicos no frontend. Para eliminar essa exposição, é necessário migrar para envio server-side via API oficial do WhatsApp Business ou provedor como Twilio.
- **Estado em memória / instância única:** rate limit e idempotência continuam voláteis e locais à instância Node.js (reinícios limpam os registros).
