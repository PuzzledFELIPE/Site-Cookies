# Cookies Artesanais

Site mobile-first em português para catálogo e pedidos de cookies artesanais. O frontend usa HTML, CSS e JavaScript sem framework; a API em Node.js + Express valida o pedido e prepara um link `wa.me` com a mensagem pronta para o cliente revisar e tocar em **Enviar** no WhatsApp. Não há pagamento online, banco de dados nem envio automático.

- **Demo:** https://site-cookies-five.vercel.app
- **Relatório de testes:** [RELATORIO-DE-TESTES.md](./RELATORIO-DE-TESTES.md)

> **Aviso de privacidade:** o fluxo `wa.me` inclui a mensagem — nome, telefone, empresa e itens do pedido — no parâmetro `text` da URL do WhatsApp. Essa URL pode aparecer no histórico do navegador e ser processada pela Meta/WhatsApp. Os números de destino ficam visíveis no código público do frontend. Caso essa exposição não seja aceitável para o seu uso, substitua o fluxo por um backend integrado à API do WhatsApp Business ou Twilio com credenciais privadas.

## Estrutura do projeto

- `api/` — adaptador da API Express para funções serverless na Vercel
- `public/` — frontend estático (`index.html`/catálogo em `/` e `/confirmacao.html`)
- `src/` — lógica principal da aplicação
- `test/` — suíte automatizada de testes (incluindo concorrência e idempotência)
- `index.js` — entrypoint configurado para deploy na Vercel *(conferir se segue necessário junto com `api/`)*
- `vercel.json` — configuração de rotas e build da Vercel
- `.env.example` — modelo das variáveis de ambiente (sem segredos)

## Requisitos

- Node.js 20 ou superior e npm.
- WhatsApp instalado ou configurado no dispositivo do cliente para concluir o envio.

## Executar localmente

```bash
npm install
cp .env.example .env
npm run dev
```

Acesse `http://localhost:3000`. O arquivo `.env` guarda apenas configurações de execução; não há tokens, credenciais do WhatsApp ou dados pessoais nele.

<details>
<summary>Windows / PowerShell</summary>

Se a política de execução do PowerShell bloquear `npm.ps1`, use `npm.cmd`:

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run dev
```

Se a porta `3000` estiver ocupada:

```powershell
$env:PORT='3100'
npm.cmd run dev
```

Nesse caso, acesse `http://localhost:3100`.
</details>

## Como funciona o pedido via WhatsApp

1. O cliente escolhe a empresa/local de atendimento (ex.: GROB ou A.C. Camargo), informa nome e telefone, marca o consentimento e envia o pedido.
2. A API valida os dados, recalcula o total pelo catálogo do servidor e devolve o texto formatado.
3. O navegador abre o WhatsApp no número de destino configurado para a opção selecionada *(ex.: `+55 XX XXXXX-XXXX` — valores reais permanecem configurados no código da aplicação)*.
4. O cliente confere o destinatário e a mensagem antes de tocar em **Enviar**. O site não consegue confirmar envio nem entrega.
5. Se o navegador bloquear a abertura da nova aba, a tela de sucesso exibe o link **Abrir WhatsApp para enviar**.

## API e segurança

| Rota | Descrição |
| --- | --- |
| `GET /api/healthz` | Verificação básica do processo (`{"status":"ok"}`). |
| `GET /api/products` | Catálogo público com preços autoritativos em centavos. |
| `POST /api/orders` | Valida o pedido, recalcula o total no servidor e retorna a mensagem pronta com `Cache-Control: no-store`. |

**Contrato do `POST /api/orders`:**
- Corpo JSON: `{ items: [{ id, quantity }], customer: { name, workplace, phone }, consent, website }` (campo `website` funciona como *honeypot*).
- Cabeçalho obrigatório/suportado: `Idempotency-Key`.
- Preços enviados pelo cliente são ignorados: os valores exibidos na tela são apenas informativos e o servidor sempre recalcula o pedido.

**Controles implementados:**
- **Rate limit:** 5 solicitações por IP a cada 10 minutos, em memória, com chaves pseudonimizadas via HMAC efêmero.
- **Idempotência:** `Idempotency-Key` normalizada para minúsculas, armazenando apenas a referência aleatória do pedido, com teto de 10.000 entradas e expiração após 15 minutos.
- **Payload e origem:** requisições acima de 12 KB são rejeitadas após checagem de `Origin` e rate limit. Não há CORS aberto; o `POST` exige `Origin` igual à origem pública da aplicação.
- **Privacidade e sessão:** dados pessoais não são gravados em logs nem persistidos no servidor. O `sessionStorage` guarda apenas IDs e quantidades do carrinho.
- **Transporte:** `HSTS` é enviado apenas em produção quando a conexão é considerada segura.

## Testes e verificações

```bash
npm test
npm run check
```

Os testes automatizados não abrem o WhatsApp nem enviam mensagens reais. A suíte da API inclui:
- **Concorrência e rate limit:** 5 pedidos simultâneos seguidos de mais 2 em paralelo (os 5 primeiros aceitos com referências únicas; os 2 extras bloqueados com HTTP `429`).
- **Corrida de idempotência:** 2 requisições simultâneas com a mesma `Idempotency-Key` (uma retorna HTTP `201`, a outra HTTP `200`, ambas com a mesma referência).

### Checklist manual de QA

1. **Responsividade e acessibilidade:** testar desktop e celular, navegação por teclado, foco visível, leitor de tela/ARIA, `prefers-reduced-motion` e animações de adição ao carrinho (pulso/brilho, salto da foto e cookie até o carrinho).
2. **Carrinho:** tentar avançar vazio (botão principal deve permanecer desabilitado), adicionar cada sabor, limitar quantidade em `20`, reduzir, remover e conferir totais e contador fixo.
3. **Sessão:** recarregar a página e confirmar que apenas IDs e quantidades retornam do `sessionStorage` — nome, telefone e empresa não ficam salvos nem aparecem nas URLs internas do site.
4. **Validação e sanitização:** testar telefones com 10, 11 e 12 dígitos e caracteres extras; nomes com menos de 2 ou mais de 80 caracteres, caracteres não permitidos e quebras de linha (devem virar espaço único antes da validação/montagem da mensagem); consentimento desmarcado e entradas contendo `<script>` (devem ser rejeitadas).
5. **Fluxo do WhatsApp:** conferir destinatário, texto e link de fallback sem tocar em *Enviar* durante testes sem autorização.
6. **Duplo envio e bloqueio:** clicar repetidamente no botão de envio (o estado de carregamento deve evitar duplicidade) e confirmar o bloqueio após 5 pedidos em 10 minutos.

## Implantação

### Opção A — Vercel (ambiente atual)

O projeto está configurado para publicação na Vercel via `api/` e `vercel.json` *(confirme se `index.js` na raiz ainda é referenciado no deploy)*.

1. Configure as variáveis de ambiente no painel da Vercel: `NODE_ENV=production`, `PUBLIC_ORIGIN` com a origem HTTPS exata (ex.: `https://site-cookies-five.vercel.app`) e `TRUST_PROXY_HOPS` conforme a topologia de proxy *(normalmente `1`; validar no ambiente Vercel)*.
2. Após o deploy, acesse `/api/healthz` e confirme o retorno `{"status":"ok"}`. Em seguida, valide `/` e `/confirmacao.html`.
3. Faça um teste manual da geração do link `wa.me` sem concluir o envio.

> **Limitação conhecida em serverless:** como o rate limit, o cache de idempotência e a chave HMAC efêmera ficam em memória, *cold starts* e múltiplas instâncias da Vercel não compartilham esse estado. Trate esses controles como *best-effort* nesse ambiente; se precisar de consistência estrita, externalize o estado (por exemplo, Redis/KV) ou use a Opção B.

### Opção B — Servidor Node.js de instância única

1. Escolha um host com Node.js 20+, HTTPS e **uma única instância** (não publique apenas como site estático, pois a API Express precisa estar em execução).
2. Envie o repositório sem `.env` nem `node_modules` (já excluídos pelo `.gitignore`). Configure instalação com `npm ci` e inicialização com `npm start`.
3. Defina `NODE_ENV=production`, `PUBLIC_ORIGIN` (ex.: `https://cookies.exemplo.com`) e `TRUST_PROXY_HOPS` (normalmente `1`); `PORT` costuma ser fornecido pelo host.
4. Valide `/api/healthz`, o catálogo, `/confirmacao.html` e o cabeçalho HSTS sobre HTTPS antes do lançamento.