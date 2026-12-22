# Integration hand-off — Cookies Artesanais

## Backend
- Project: workspace root (`src/`); static frontend is served by Express from `public/`.
- Run: `npm start` (development: `npm run dev`); default port `3000`, override with `PORT`.
- Build: none required; syntax/tests: `npm run check`, `npm test`.
- Health: `GET /api/healthz` (returns `{ "status": "ok" }` with `Cache-Control: no-store`).
- Notification: no server-side messaging provider or credentials. `POST /api/orders` validates the order, recalculates totals in integer cents, and returns `{ ok, orderNumber, message }`. The frontend constructs an encoded `https://wa.me/...` link (`public/js/whatsapp-link.js`) so the customer reviews and sends manually.

## Frontend
- Project: `public/`; same-origin with the API (`index.html`, `confirmacao.html`, `privacidade.html`).
- Run: `npm run dev` from workspace root; static frontend is served by Express.
- Build: none (plain HTML/CSS/JavaScript).
- Live API seam: `public/js/app.js` and `public/js/confirmation.js` fetch `GET /api/products`; `public/js/confirmation.js` posts validated IDs/quantities and customer fields to `POST /api/orders`.
- Mock files/data to remove: none; catalog and prices are fetched from the backend. No duplicated frontend price catalog.
- WhatsApp routing: public destination numbers in `public/js/whatsapp-link.js` mapped strictly by workplace allowlist (`GROB` and `A.C. Camargo`).

## API route inventory
- `GET /api/healthz`
- `GET /api/products`
- `POST /api/orders` — IDs/quantities, customer details (`name`, `workplace` in `GROB | A.C. Camargo`, `phone` with 10–11 digits), `consent`, `website` honeypot; enforces `Origin`, rate limit (5 req / 10 min / IP, max 10,000 buckets), 12 KB JSON body limit, and UUID v4 `Idempotency-Key` (case-insensitive, max 10,000 entries, 15 min TTL).
- Any unknown `/api/*` route returns JSON `404` with `Cache-Control: no-store`.

## Data
- Datastore: none by design; no database, no Blob Storage, no migrations, and no seed data.
- The server keeps only short-lived HMAC-pseudonymized rate-limit buckets and random order numbers for idempotency in memory. It never persists orders or personal data.
- Browser `sessionStorage` contains only product IDs and quantities.

## Shared types
- None; frontend is plain JavaScript and backend is JavaScript.

## Services
- Frontend (HTML/CSS/JS) — Essential.
- Node.js/Express API — Essential.
- Database/storage service — none.
- External messaging API — none (client-side `wa.me` hand-off only; known privacy trade-off documented in `README.md`, `confirmacao.html`, `privacidade.html` and `RELATORIO-DE-TESTES.md`).
