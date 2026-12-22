const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { publicCatalog } = require('./catalog');
const {
  createWhatsAppMessage,
  makeOrderNumber,
  validateOrder,
} = require('./orders');

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 5;
const RATE_CLEANUP_INTERVAL_MS = 60 * 1000;
const MAX_RATE_BUCKETS = 10000;
const IDEMPOTENCY_TTL_MS = 15 * 60 * 1000;
const IDEMPOTENCY_CLEANUP_INTERVAL_MS = 60 * 1000;
const MAX_IDEMPOTENCY_ENTRIES = 10000;
const staticDirectory = path.join(__dirname, '..', 'public');

function parsePublicOrigin(value) {
  if (value === undefined || value === null || String(value).trim() === '') return '';
  let parsed;
  try {
    parsed = new URL(String(value).trim());
  } catch {
    throw new Error('PUBLIC_ORIGIN must be a valid http(s) origin.');
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin === 'null') {
    throw new Error('PUBLIC_ORIGIN must be a valid http(s) origin.');
  }
  return parsed.origin;
}

function parseTrustProxyHops(value) {
  if (value === undefined || value === null || String(value).trim() === '') return 0;
  const raw = String(value).trim();
  if (!/^\d+$/.test(raw)) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 5.');
  }
  const hops = Number.parseInt(raw, 10);
  if (hops < 0 || hops > 5) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 5.');
  }
  return hops;
}

function setSecurityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'",
  );
  res.setHeader('X-Frame-Options', 'DENY');
  if (process.env.NODE_ENV === 'production' && req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function createApp(options = {}) {
  const app = express();
  const publicOrigin = parsePublicOrigin(
    options.publicOrigin !== undefined ? options.publicOrigin : process.env.PUBLIC_ORIGIN,
  );
  const rateSecret = crypto.randomBytes(32);
  const requestsByClient = new Map();
  const idempotency = new Map();
  let lastRateCleanupAt = 0;
  let lastIdempotencyCleanupAt = 0;
  const rateBucketCap = Number.isInteger(options.rateBucketCap) && options.rateBucketCap > 0
    ? Math.min(options.rateBucketCap, MAX_RATE_BUCKETS)
    : MAX_RATE_BUCKETS;
  const idempotencyCap = Number.isInteger(options.idempotencyCap) && options.idempotencyCap > 0
    ? Math.min(options.idempotencyCap, MAX_IDEMPOTENCY_ENTRIES)
    : MAX_IDEMPOTENCY_ENTRIES;

  const trustProxyHops = parseTrustProxyHops(
    options.trustProxyHops !== undefined ? options.trustProxyHops : process.env.TRUST_PROXY_HOPS,
  );
  app.set('trust proxy', trustProxyHops);

  app.disable('x-powered-by');
  app.use(setSecurityHeaders);
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const parseOrderJson = express.json({ limit: '12kb', strict: true, type: 'application/json' });

  app.get('/api/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/products', (_req, res) => {
    res.json({ products: publicCatalog() });
  });

  function verifyOrigin(req, res, next) {
    // Same-origin JSON POST plus this allowlist blocks browser-based cross-site submissions.
    const origin = req.get('origin');
    if (!origin || origin === 'null') {
      return res.status(403).json({ error: 'Origem não permitida.' });
    }
    let parsedOrigin;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      return res.status(403).json({ error: 'Origem não permitida.' });
    }
    const host = req.get('host');
    const expectedOrigin = publicOrigin || (host ? `${req.protocol}://${host}` : '');
    if (!expectedOrigin || parsedOrigin.origin !== expectedOrigin) {
      return res.status(403).json({ error: 'Origem não permitida.' });
    }
    return next();
  }

  function pruneRateBuckets(now, force = false) {
    if (!force && now - lastRateCleanupAt < RATE_CLEANUP_INTERVAL_MS) return;
    for (const [clientKey, timestamps] of requestsByClient) {
      const recent = timestamps.filter((timestamp) => now - timestamp < RATE_WINDOW_MS);
      if (recent.length === 0) requestsByClient.delete(clientKey);
      else requestsByClient.set(clientKey, recent);
    }
    lastRateCleanupAt = now;
  }

  function limitRequests(req, res, next) {
    // Keep only HMAC-pseudonymized IP buckets and timestamps in process memory.
    const identity = req.ip || req.socket.remoteAddress || 'unknown';
    const key = crypto.createHmac('sha256', rateSecret).update(identity).digest('hex');
    const now = Date.now();
    pruneRateBuckets(now);
    const active = (requestsByClient.get(key) || []).filter((timestamp) => now - timestamp < RATE_WINDOW_MS);
    if (active.length >= RATE_LIMIT) {
      requestsByClient.set(key, active);
      return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
    }
    if (!requestsByClient.has(key) && requestsByClient.size >= rateBucketCap) {
      pruneRateBuckets(now, true);
      if (requestsByClient.size >= rateBucketCap) {
        return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
      }
    }
    active.push(now);
    requestsByClient.set(key, active);
    return next();
  }

  function pruneIdempotency(now, force = false) {
    if (!force && now - lastIdempotencyCleanupAt < IDEMPOTENCY_CLEANUP_INTERVAL_MS) return;
    for (const [key, entry] of idempotency) {
      if (entry.expiresAt <= now) idempotency.delete(key);
      else break;
    }
    lastIdempotencyCleanupAt = now;
  }

  app.post('/api/orders', verifyOrigin, limitRequests, parseOrderJson, (req, res) => {
    const rawIdempotencyKey = req.get('idempotency-key');
    if (!rawIdempotencyKey || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawIdempotencyKey)) {
      return res.status(400).json({ error: 'Não foi possível validar o pedido.' });
    }
    const idempotencyKey = rawIdempotencyKey.toLowerCase();

    const validation = validateOrder(req.body);
    if (validation.errors.includes('honeypot-filled')) {
      // Do not return or retain customer data for a filled honeypot.
      return res.status(202).json({ ok: true });
    }
    if (validation.errors.length > 0) {
      return res.status(400).json({ error: 'Confira os dados do pedido e tente novamente.' });
    }

    const now = Date.now();
    pruneIdempotency(now);
    const existing = idempotency.get(idempotencyKey);
    const validExisting = existing && existing.expiresAt > now ? existing : null;
    if (existing && !validExisting) {
      idempotency.delete(idempotencyKey);
    }
    if (!validExisting && idempotency.size >= idempotencyCap) {
      pruneIdempotency(now, true);
      if (idempotency.size >= idempotencyCap) {
        return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
      }
    }
    const orderNumber = validExisting ? validExisting.orderNumber : makeOrderNumber();
    if (!validExisting) {
      // Retain only the random order number; never cache the message or customer data.
      idempotency.set(idempotencyKey, { orderNumber, expiresAt: now + IDEMPOTENCY_TTL_MS });
    }
    const message = createWhatsAppMessage(validation.order, orderNumber);
    return res.status(validExisting ? 200 : 201).json({ ok: true, orderNumber, message });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Recurso não encontrado.' });
  });

  app.use(express.static(staticDirectory, {
    extensions: ['html'],
    index: 'index.html',
    maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));

  app.use((err, _req, res, _next) => {
    res.set('Cache-Control', 'no-store');
    if (err && (err.type === 'entity.too.large' || err.status === 413)) {
      return res.status(413).json({ error: 'O pedido excede o tamanho permitido.' });
    }
    if (err && (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported' || err.status === 415)) {
      return res.status(415).json({ error: 'Formato de pedido não suportado.' });
    }
    if (err && err.status === 400 && (err instanceof SyntaxError || err.type === 'entity.parse.failed' || err.type === 'request.aborted')) {
      return res.status(400).json({ error: 'Formato de pedido inválido.' });
    }
    return res.status(500).json({ error: 'Ocorreu um erro. Tente novamente mais tarde.' });
  });

  return app;
}

module.exports = { createApp };
