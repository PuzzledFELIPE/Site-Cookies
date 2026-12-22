# Cookies Artesanais

Site mobile-first em português para catálogo e pedidos. O frontend é HTML/CSS/JavaScript sem framework; a API Node.js + Express valida o pedido e prepara um link wa.me com a mensagem pronta. O cliente revisa os dados e toca em **Enviar** no WhatsApp. Não há pagamento, banco de dados ou envio automático.

**Aviso de privacidade:** o fluxo wa.me coloca a mensagem — incluindo nome, telefone, empresa e pedido — no parâmetro `text` da URL do WhatsApp. Essa URL pode aparecer no histórico do navegador e ser processada pela Meta/WhatsApp. Os números de destino ficam visíveis no código público do frontend. Se não aceitar essa exposição, não use este fluxo; a alternativa é um backend com API WhatsApp Business/Twilio e credenciais privadas.

## Requisitos

- Node.js 20 ou superior e npm.
- WhatsApp instalado/configurado no dispositivo do cliente para concluir o envio.

## Executar localmente

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run dev
```

Abra `http://localhost:3000`. O `.env` guarda apenas configurações de execução; não há tokens, credenciais WhatsApp ou dados pessoais nele. O backend valida o pedido via POST JSON e devolve a mensagem sem armazená-la. O navegador abre `https://wa.me/...` com o texto pronto; o pedido só é enviado se o cliente tocar em **Enviar** no WhatsApp.

Se a política de execução do PowerShell bloquear `npm.ps1` no Windows, use o shim `npm.cmd` nos mesmos comandos (`npm.cmd install`, `npm.cmd run dev`, `npm.cmd test`).
Se a porta 3000 estiver ocupada, use `$env:PORT='3100'; npm.cmd run dev` e abra `http://localhost:3100`.

## Como funciona o WhatsApp

1. A pessoa seleciona GROB ou A.C. Camargo; a API valida a opção junto com nome, telefone, consentimento e itens, recalcula o total pelo catálogo do servidor e gera o texto formatado.
2. O navegador abre o WhatsApp no destino correspondente à empresa selecionada: GROB usa +55 11 91374-0003 e A.C. Camargo usa +55 11 97236-8160.
3. O cliente confere o destinatário e a mensagem e toca em **Enviar**. O site não consegue confirmar que a pessoa enviou (nem se a mensagem foi entregue).
4. Se o navegador bloquear a nova aba, a tela de sucesso oferece o link **Abrir WhatsApp para enviar**.

Os dois números de WhatsApp ficam públicos no frontend e são usados somente para abrir a conversa pré-preenchida correspondente à empresa escolhida. Não há credenciais ou tokens WhatsApp.

## API

- `GET /api/healthz` — verificação básica do processo.
- `GET /api/products` — catálogo público; preços autoritativos em centavos.
- `POST /api/orders` — recebe `{ items: [{ id, quantity }], customer: { name, workplace, phone }, consent, website }` e o cabeçalho `Idempotency-Key`. Não aceita preços no payload: valida e recalcula os valores no servidor e devolve mensagem com `Cache-Control: no-store`; não envia mensagens.

O catálogo está em `/`; a página de confirmação é `/confirmacao.html`. O botão principal fica desabilitado até haver pelo menos um item. Os preços e o total da tela são informativos: o backend sempre recalcula o pedido.

O limite é cinco solicitações por IP em dez minutos, em memória. Chaves do rate limit são pseudonimizadas com HMAC efêmero; a chave de idempotência (normalizada para minúsculas) guarda somente o número aleatório do pedido, tem teto de 10.000 entradas e expira após 15 minutos. Reinícios limpam esses registros. Payloads acima de 12 KB são rejeitados após checagem de `Origin` e rate limit. Não há CORS habilitado; o POST exige `Origin` igual à origem pública da aplicação. Dados pessoais não são gravados em logs nem persistidos no servidor.

## Testes e verificações

```powershell
npm test
npm run check
```

Testes automatizados não abrem WhatsApp nem enviam mensagem real. Verificação manual recomendada:

Os testes da API também enviam cinco pedidos simultaneamente e, em seguida, mais dois em paralelo: os cinco primeiros devem ser aceitos com referências únicas e os dois seguintes limitados (HTTP 429). Há ainda um teste com duas requisições simultâneas usando a mesma chave de idempotência: uma cria o pedido (HTTP 201), a outra recebe HTTP 200, e ambas retornam a mesma referência.

1. Abrir o site em desktop e celular; testar navegação por teclado, foco visível, leitor de tela/ARIA e `prefers-reduced-motion`. Ao adicionar um sabor, conferir pulso/brilho, salto da foto e cookie voando até o carrinho.
2. Tentar continuar com carrinho vazio; adicionar cada sabor, aumentar até 20, confirmar que não passa de 20, reduzir, remover e conferir totais e o contador fixo.
3. Recarregar a página na mesma sessão e conferir que somente IDs/quantidades são restaurados. Nome/telefone/local não ficam no `sessionStorage` nem nas URLs do próprio site; eles são colocados na URL do WhatsApp apenas ao abrir o link, conforme o aviso de privacidade.
4. Testar telefone com 10 e 11 dígitos, uma entrada de 12 dígitos e caracteres extras (como letras ou `<script>`), nome com menos de 2 ou mais de 80 caracteres, caracteres fora do conjunto permitido, dados ausentes, consentimento desmarcado, texto com quebras de linha e `<script>`. Entradas `<script>` e telefones com caracteres inválidos devem ser rejeitados; quebras de linha no nome são convertidas para espaço único antes da validação e montagem da mensagem (nunca criando linhas falsas nem sendo interpretadas como HTML).
5. Confirmar que o WhatsApp abre com texto e destinatário corretos, que o site não envia por conta própria e que o cliente precisa tocar em **Enviar**. Não toque em Enviar durante uma verificação de QA sem autorização.
6. Clicar repetidamente no envio e confirmar que o estado de carregamento impede envios duplicados; confirmar bloqueio após cinco pedidos em dez minutos.

## Implantação

1. Escolha um host que execute aplicações **Node.js 20+** com HTTPS e mantenha uma única instância (por exemplo, um serviço Node gerenciado ou seu próprio servidor). Não publique como site estático: a API Express precisa estar em execução.
2. Envie o projeto para o repositório que o host implantará. Não inclua `.env` nem `node_modules`; o `.gitignore` já exclui ambos. O host deve instalar dependências com `npm ci` e iniciar com `npm start`.
3. No painel do host, configure `NODE_ENV=production`, `PUBLIC_ORIGIN` como a origem HTTPS exata (por exemplo `https://cookies.exemplo.com`) e `TRUST_PROXY_HOPS` conforme o número de proxies confiáveis (normalmente `1`). Não há segredos de WhatsApp a cadastrar. O host normalmente fornece `PORT`.
4. Configure domínio e HTTPS no host, faça o deploy e abra `/api/healthz`; a resposta deve ser `{"status":"ok"}`. Depois verifique o catálogo e a página `/confirmacao.html`.
5. Faça um teste manual conferindo a URL de destino e o conteúdo da mensagem, sem tocar em Enviar até estar pronto para encaminhar o pedido.

HSTS é enviado somente em produção quando a conexão é considerada segura; confirme HTTPS e a configuração de proxy antes do lançamento. A limitação e idempotência são locais à instância e voláteis; com a restrição de não manter dados, use uma única instância. O site não inclui pagamentos.
