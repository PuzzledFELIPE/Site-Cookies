# Cookies Artesanais

**Status**: Implemented and updated to reflect the active `wa.me` architecture  
**Updated**: 2026-12-21  
**Mode**: Plan (synced with codebase)

## 1. Visão do projeto

Site mobile-first em português do Brasil para exibir cookies artesanais,
montar um carrinho temporário e preparar pedidos validados para envio manual
via link `wa.me` no WhatsApp, sem armazenar dados pessoais no servidor.

- **Frontend**: HTML, CSS e JavaScript sem framework (`index.html`,
  `confirmacao.html`, `privacidade.html`), servido pelo backend na mesma origem.
- **Backend**: Node.js + Express, com catálogo e preços mantidos no servidor.
- **Notificações**: link `https://wa.me/...` construído no cliente
  (`public/js/whatsapp-link.js`) a partir da mensagem validada e devolvida
  pela API. Não há SDK Twilio, credenciais de mensageria nem envio automático;
  o cliente revisa e toca em **Enviar** no WhatsApp.
- **Dados persistentes**: nenhum. Não há banco de dados nem Blob Storage. O
  navegador guarda somente IDs de produto e quantidades em `sessionStorage`; o
  servidor não guarda pedidos nem dados pessoais.
- **Pagamento**: não existe tela, campo, cálculo de cobrança ou integração de
  pagamento. O site informa que o pagamento é feito pessoalmente na entrega.

## 2. Requisitos funcionais

- Identidade visual aconchegante em tons de marrom, vinho/bordô, creme e
  caramelo, título cursivo, cartão arredondado, fotos, preços em pílulas e
  banner de pedido.
- Quatro produtos definidos no servidor (`src/catalog.js`): Tradicional (`800`
  centavos), Churros (`900`), Nutella (`1000`) e Red Velvet com Cream Cheese
  (`1000`).
- Adicionar ao carrinho ao selecionar o nome ou botão **Adicionar**, ajustar
  quantidade de `1` a `20`, remover produtos e exibir contagem, subtotais e
  total.
- Calcular valores em centavos inteiros. A API recebe somente IDs e
  quantidades e recalcula todos os valores usando seu catálogo confiável.
- Persistir durante a sessão somente `{ id, quantity }`; descartar ou
  normalizar conteúdo inválido ao restaurar o carrinho.
- Desabilitar o botão de pedido quando o carrinho estiver vazio. A página
  `/confirmacao.html` apresenta o resumo e coleta:
  - Nome completo (`2–80` caracteres, normalizado em `NFC`);
  - Empresa selecionada em lista fixa (`GROB` ou `A.C. Camargo`);
  - Telefone com DDD (`10` ou `11` dígitos, aceitando apenas dígitos, espaço,
    parênteses, ponto e hífen).
- Exigir consentimento LGPD com aviso explícito sobre inclusão dos dados no link
  `wa.me`, aviso de pagamento presencial e link para `/privacidade.html`.
- Após validação da API, exibir número de referência (`COOKIE-...`), abrir o
  WhatsApp em nova aba (com link manual de fallback se bloqueado) e oferecer
  botão para novo pedido, que limpa o carrinho.
- Exibir erros genéricos e estado de carregamento; impedir envio duplicado.

## 3. Arquitetura e estrutura atual

- `public/`: páginas (`index.html`, `confirmacao.html`, `privacidade.html`),
  estilos (`css/styles.css`), JavaScript (`js/app.js`, `js/confirmation.js`,
  `js/whatsapp-link.js`) e quatro PNGs locais em `images/`.
- `src/`: servidor HTTP (`server.js`), aplicação Express e middlewares de
  segurança (`app.js`), catálogo autoritativo (`catalog.js`) e validação /
  formatação de pedido (`orders.js`).
- `test/`: testes automatizados nativos do Node (`api.test.js`,
  `orders.test.js`, `whatsapp-link.test.js`).
- `.env.example`: apenas `NODE_ENV`, `PORT`, `PUBLIC_ORIGIN` e
  `TRUST_PROXY_HOPS`. Não existem segredos ou tokens de WhatsApp.
- `package.json` e `package-lock.json`: apenas `express` e `dotenv`.
- Um único host serve frontend e API, com instância única (estado em memória).

## 4. Contrato da API

- `GET /api/healthz` — retorna `{ "status": "ok" }` com `Cache-Control: no-store`.
- `GET /api/products` — retorna o catálogo público com preços em centavos.
- `POST /api/orders` — exige `Origin` permitido, aplica rate limit e só então
  faz parsing JSON (máximo `12 KB`). Valida `Idempotency-Key` (UUID v4,
  case-insensitive), `items`, `customer`, `consent` e `website` (honeypot).
  Não aceita preços, subtotais, totais nem campos inesperados (incluindo
  `__proto__`). Recalcula o total em centavos no servidor, sanitiza quebras de
  linha no nome e devolve `{ ok: true, orderNumber, message }` sem enviar nem
  persistir a mensagem.
- Qualquer rota `/api/*` desconhecida retorna JSON `404` com `Cache-Control: no-store`.

## 5. Segurança, privacidade e risco conhecido

- Validar e normalizar entradas no cliente e no servidor; rejeitar campos
  inesperados, produtos inexistentes, quantidades fora de `1–20`, empresas fora
  da allowlist, caracteres inválidos em `name`/`phone`, consentimento ausente e
  payloads excessivos ou com charset não suportado (`415`).
- Não usar `innerHTML` com dados externos; inserir texto apenas com APIs seguras
  do DOM e codificar a mensagem no parâmetro único `text` de `https://wa.me/...`.
- Remover caracteres de controle e quebras de linha de todos os campos usados na
  mensagem (`cleanText`).
- Aplicar cabeçalhos `CSP` restritivo, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
  `X-DNS-Prefetch-Control: off`, `Cross-Origin-Resource-Policy: same-origin`,
  `Cross-Origin-Opener-Policy: same-origin-allow-popups` e HSTS apenas em
  produção HTTPS confiável.
- `Cache-Control: no-store` em todas as respostas `/api/*`, incluindo erros.
- Rate limit (5 pedidos por IP em 10 min, HMAC efêmero, teto de 10.000 buckets)
  e idempotência (apenas `orderNumber`, TTL de 15 min, teto de 10.000 entradas,
  chaves em minúsculas) em memória.
- `PUBLIC_ORIGIN` normalizado e validado na inicialização; `TRUST_PROXY_HOPS`
  estrito entre `0` e `5`.
- Não registrar nome, telefone, empresa, corpo do pedido ou mensagem em logs.
- **Risco conhecido da arquitetura atual (`wa.me`):** para pré-preencher o
  WhatsApp sem servidor de mensageria, os dados do pedido ficam no parâmetro
  `text` da URL `wa.me` (visível no histórico do navegador e processado pela
  Meta/WhatsApp), e os números de destino das duas empresas ficam públicos no
  frontend. Caso não seja aceitável, a alternativa é migrar para envio
  server-side via API oficial do WhatsApp Business ou Twilio com credenciais
  privadas.

## 6. Acessibilidade e movimento

- Botões reais, navegação por teclado, foco visível, `aria-label` e
  `aria-live` para atualizações do carrinho e avisos.
- Respeito a `prefers-reduced-motion` no CSS e no JavaScript.
- Layout responsivo, rótulos visíveis e texto alternativo nas imagens.

## 7. Configuração e implantação

- Executar em host Node.js 20+ com HTTPS em instância única (`npm ci` e
  `npm start`). Não publicar como site estático.
- Configurar `NODE_ENV=production`, `PUBLIC_ORIGIN` com a origem HTTPS exata e
  `TRUST_PROXY_HOPS` conforme o número de proxies confiáveis.
- Nenhum segredo de mensageria é necessário no modelo `wa.me`.

## 8. Validação automatizada atual

- `npm.cmd test`: 38 testes (`api.test.js`, `orders.test.js`,
  `whatsapp-link.test.js`), todos sem abrir WhatsApp real nem enviar mensagens.
- `npm.cmd run check`: verificação de sintaxe dos arquivos de produção (além de
  `node --check` nos arquivos de teste).
- `npm.cmd audit --audit-level=low`: 0 vulnerabilidades reportadas.
- Detalhes completos em `RELATORIO-DE-TESTES.md`.
