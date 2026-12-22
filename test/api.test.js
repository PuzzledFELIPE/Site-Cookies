const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createApp } = require('../src/app');

async function withServer(options, run) {
  const server = createApp(options).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ baseUrl, server });
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

function validBody() {
  return {
    items: [{ id: 'tradicional', quantity: 2 }],
    customer: { name: 'Ana Silva', workplace: 'GROB', phone: '11999991234' },
    consent: true,
    website: '',
  };
}

function sendOrder(baseUrl, body = validBody(), key = crypto.randomUUID(), origin = baseUrl) {
  return fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      'Idempotency-Key': key,
    },
    body: JSON.stringify(body),
  });
}

test('serves same-origin catalog and security headers', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const response = await fetch(`${baseUrl}/api/products`);
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.products.length, 4);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  });
});

test('sends HSTS only for production requests trusted as HTTPS', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await withServer({ trustProxyHops: 1 }, async ({ baseUrl }) => {
      const secure = await fetch(`${baseUrl}/api/healthz`, {
        headers: { 'X-Forwarded-Proto': 'https' },
      });
      const insecure = await fetch(`${baseUrl}/api/healthz`);
      assert.match(secure.headers.get('strict-transport-security'), /max-age=31536000/);
      assert.equal(insecure.headers.get('strict-transport-security'), null);
    });
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test('serves the storefront, privacy page and exactly the four product images', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const [home, confirmation, privacy, products] = await Promise.all([
      fetch(baseUrl),
      fetch(`${baseUrl}/confirmacao.html`),
      fetch(`${baseUrl}/privacidade.html`),
      fetch(`${baseUrl}/api/products`),
    ]);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Cardápio de cookies/);
    assert.equal(confirmation.status, 200);
    assert.match(await confirmation.text(), /Confirme seu pedido/);
    assert.equal(privacy.status, 200);
    assert.match(await privacy.text(), /Política de privacidade/);
    const catalog = await products.json();
    assert.deepEqual(catalog.products.map((product) => product.priceCents), [800, 900, 1000, 1000]);
    for (const product of catalog.products) {
      const image = await fetch(new URL(product.image, baseUrl));
      assert.equal(image.status, 200);
      assert.match(image.headers.get('content-type'), /image\/png/);
    }
  });
});

test('returns a no-store, preformatted WhatsApp message without sending it', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const key = crypto.randomUUID();
    const response = await sendOrder(baseUrl, validBody(), key);
    const result = await response.json();
    assert.equal(response.status, 201);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(result.ok, true);
    assert.match(result.orderNumber, /^COOKIE-/);
    assert.match(result.message, /Novo pedido #COOKIE-/);
    assert.match(result.message, /Itens:\n  • 2x Tradicional — R\$ 16,00/);
    assert.match(result.message, /Total: R\$ 16,00/);
    assert.match(result.message, /Cliente: Ana Silva/);
    assert.match(result.message, /Trabalha em: GROB/);
    assert.match(result.message, /Telefone: \(11\) 99999-1234/);
  });
});

test('does not log customer data while preparing a WhatsApp message', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const captured = [];
    const original = {
      log: console.log,
      warn: console.warn,
      error: console.error,
    };
    const capture = (...values) => captured.push(values.map(String).join(' '));
    console.log = capture;
    console.warn = capture;
    console.error = capture;
    try {
      const response = await sendOrder(baseUrl);
      assert.equal(response.status, 201);
      await response.arrayBuffer();
    } finally {
      console.log = original.log;
      console.warn = original.warn;
      console.error = original.error;
    }
    assert.deepEqual(captured, []);
  });
});

test('reuses an idempotency key and returns the same order number', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const key = crypto.randomUUID();
    const first = await sendOrder(baseUrl, validBody(), key);
    const firstBody = await first.json();
    const changedCustomer = validBody();
    changedCustomer.customer.name = 'Joana Lima';
    const duplicate = await sendOrder(baseUrl, changedCustomer, key);
    const duplicateBody = await duplicate.json();
    assert.equal(first.status, 201);
    assert.equal(duplicate.status, 200);
    assert.equal(firstBody.orderNumber, duplicateBody.orderNumber);
    assert.match(duplicateBody.message, /Cliente: Joana Lima/);
    assert.doesNotMatch(duplicateBody.message, /Ana Silva/);
  });
});

test('handles simultaneous duplicate requests with one idempotent order number', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const key = crypto.randomUUID();
    const firstBody = validBody();
    const secondBody = validBody();
    secondBody.customer.name = 'Joana Lima';

    const responses = await Promise.all([
      sendOrder(baseUrl, firstBody, key),
      sendOrder(baseUrl, secondBody, key),
    ]);
    const results = await Promise.all(responses.map((response) => response.json()));

    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
    assert.equal(results[0].orderNumber, results[1].orderNumber);
    assert.match(results[0].message, /Cliente: Ana Silva/);
    assert.match(results[1].message, /Cliente: Joana Lima/);
  });
});

test('processes consecutive bursts of simultaneous orders within the rate limit', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const firstBurst = await Promise.all(
      Array.from({ length: 5 }, (_, index) => {
        const body = validBody();
        body.customer.name = ['Ana Silva', 'Bia Lima', 'Caio Souza', 'Dora Reis', 'Eva Melo'][index];
        return sendOrder(baseUrl, body, crypto.randomUUID());
      }),
    );
    const firstResults = await Promise.all(firstBurst.map((response) => response.json()));

    assert.deepEqual(firstBurst.map((response) => response.status), [201, 201, 201, 201, 201]);
    assert.equal(new Set(firstResults.map((result) => result.orderNumber)).size, 5);
    assert.ok(firstResults.every((result) => result.ok && typeof result.message === 'string'));

    const secondBurst = await Promise.all([
      sendOrder(baseUrl, validBody(), crypto.randomUUID()),
      sendOrder(baseUrl, validBody(), crypto.randomUUID()),
    ]);
    assert.deepEqual(secondBurst.map((response) => response.status), [429, 429]);
    const errors = await Promise.all(secondBurst.map((response) => response.json()));
    assert.ok(errors.every((result) => result.error === 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'));
  });
});

test('rejects a foreign origin and a tampered payload', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const foreign = await sendOrder(baseUrl, validBody(), crypto.randomUUID(), 'https://other.example');
    assert.equal(foreign.status, 403);

    const tampered = validBody();
    tampered.items[0].priceCents = 1;
    const invalid = await sendOrder(baseUrl, tampered);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).message, undefined);
  });
});

test('honeypot is silently accepted without returning a message', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const body = validBody();
    body.website = 'bot';
    const response = await sendOrder(baseUrl, body);
    const result = await response.json();
    assert.equal(response.status, 202);
    assert.equal(result.orderNumber, undefined);
    assert.equal(result.message, undefined);
  });
});

test('limits requests to five per IP in the rolling ten-minute window', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const responses = [];
    for (let index = 0; index < 6; index += 1) {
      responses.push(await sendOrder(baseUrl, validBody(), crypto.randomUUID()));
    }
    assert.deepEqual(responses.map((response) => response.status), [201, 201, 201, 201, 201, 429]);
  });
});

test('rejects malformed, oversized and non-JSON request bodies without details', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const headers = { Origin: baseUrl, 'Idempotency-Key': crypto.randomUUID() };
    const malformed = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{"items":',
    });
    assert.equal(malformed.status, 400);
    assert.doesNotMatch(await malformed.text(), /SyntaxError|stack|customer/i);

    const oversized = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filler: 'x'.repeat(13 * 1024) }),
    });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(await oversized.text(), /SyntaxError|stack|filler/i);

    const nonJson = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'text/plain' },
      body: JSON.stringify(validBody()),
    });
    assert.equal(nonJson.status, 400);
    assert.doesNotMatch(await nonJson.text(), /Ana Silva|GROB|11999991234/);
  });
});

test('rejects invalid idempotency keys and missing or opaque origins', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const badKey = await sendOrder(baseUrl, validBody(), 'not-a-uuid');
    assert.equal(badKey.status, 400);
    const invalidVersion = await sendOrder(baseUrl, validBody(), '00000000-0000-0000-0000-000000000000');
    assert.equal(invalidVersion.status, 400);

    const noOrigin = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify(validBody()),
    });
    assert.equal(noOrigin.status, 403);

    const opaqueOrigin = await sendOrder(baseUrl, validBody(), crypto.randomUUID(), 'null');
    assert.equal(opaqueOrigin.status, 403);
  });
});

test('bounds in-memory rate-limit buckets when requests use many client IPs', async () => {
  await withServer({ trustProxyHops: 1, rateBucketCap: 2 }, async ({ baseUrl }) => {
    const responses = [];
    for (const ip of ['198.51.100.10', '198.51.100.11', '198.51.100.12']) {
      responses.push(await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'Idempotency-Key': crypto.randomUUID(),
          'X-Forwarded-For': ip,
        },
        body: JSON.stringify(validBody()),
      }));
    }
    assert.deepEqual(responses.map((response) => response.status), [201, 201, 429]);
  });
});

test('rejects prototype-like fields across body, items and customer with otherwise valid data', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const headers = {
      'Content-Type': 'application/json',
      Origin: baseUrl,
    };
    const payloads = [
      '{"items":[{"id":"tradicional","quantity":1}],"customer":{"name":"Ana Silva","workplace":"GROB","phone":"11999991234","__proto__":{"admin":true}},"consent":true,"website":""}',
      '{"items":[{"id":"tradicional","quantity":1,"__proto__":{"admin":true}}],"customer":{"name":"Ana Silva","workplace":"GROB","phone":"11999991234"},"consent":true,"website":""}',
      '{"__proto__":{"admin":true},"items":[{"id":"tradicional","quantity":1}],"customer":{"name":"Ana Silva","workplace":"GROB","phone":"11999991234"},"consent":true,"website":""}',
    ];
    for (const malicious of payloads) {
      const response = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() },
        body: malicious,
      });
      assert.equal(response.status, 400);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.doesNotMatch(await response.text(), /admin|stack|prototype/i);
      assert.equal(({}).admin, undefined);
    }
  });
});

test('treats idempotency keys case-insensitively', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const key = crypto.randomUUID().toLowerCase();
    const first = await sendOrder(baseUrl, validBody(), key);
    const second = await sendOrder(baseUrl, validBody(), key.toUpperCase());
    const firstBody = await first.json();
    const secondBody = await second.json();
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(firstBody.orderNumber, secondBody.orderNumber);
  });
});

test('bounds in-memory idempotency entries and returns generic 429 when full', async () => {
  await withServer({ idempotencyCap: 2 }, async ({ baseUrl }) => {
    const k1 = crypto.randomUUID();
    const k2 = crypto.randomUUID();
    const k3 = crypto.randomUUID();
    const r1 = await sendOrder(baseUrl, validBody(), k1);
    const r2 = await sendOrder(baseUrl, validBody(), k2);
    const r3 = await sendOrder(baseUrl, validBody(), k3);
    const reuse = await sendOrder(baseUrl, validBody(), k1);
    assert.deepEqual([r1.status, r2.status, r3.status, reuse.status], [201, 201, 429, 200]);
    assert.equal(r3.headers.get('cache-control'), 'no-store');
  });
});

test('blocks foreign origin and rate-limited requests before JSON parsing', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const foreignMalformed = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://other.example',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: '{"broken":',
    });
    assert.equal(foreignMalformed.status, 403);
    assert.equal(foreignMalformed.headers.get('cache-control'), 'no-store');

    for (let index = 0; index < 5; index += 1) {
      const ok = await sendOrder(baseUrl, validBody(), crypto.randomUUID());
      assert.equal(ok.status, 201);
    }
    const limitedOversized = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ filler: 'x'.repeat(13 * 1024) }),
    });
    assert.equal(limitedOversized.status, 429);
    assert.equal(limitedOversized.headers.get('cache-control'), 'no-store');
  });
});

test('rejects unsupported charset cleanly with 415 and no-store', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const response = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-32',
        Origin: baseUrl,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify(validBody()),
    });
    assert.equal(response.status, 415);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(await response.text(), /stack|charset|utf-32/i);
  });
});

test('enforces strict headers, no-store on API errors and JSON 404 for unknown API paths', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const health = await fetch(`${baseUrl}/api/healthz`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok' });
    assert.equal(health.headers.get('cache-control'), 'no-store');
    assert.equal(health.headers.get('x-powered-by'), null);
    assert.equal(health.headers.get('x-dns-prefetch-control'), 'off');
    assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(health.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(health.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
    assert.match(health.headers.get('permissions-policy'), /camera=\(\)/);

    const missingApi = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(missingApi.status, 404);
    assert.equal(missingApi.headers.get('cache-control'), 'no-store');
    assert.match(missingApi.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await missingApi.json(), { error: 'Recurso não encontrado.' });
  });
});

test('does not expose dotfiles, config, source files or traversal paths', async () => {
  await withServer({}, async ({ baseUrl }) => {
    for (const target of [
      '/.env',
      '/.env.example',
      '/.gitignore',
      '/.azure/project-plan.md',
      '/package.json',
      '/src/app.js',
      '/%2e%2e/package.json',
    ]) {
      const response = await fetch(`${baseUrl}${target}`);
      assert.equal(response.status, 404, `expected 404 for ${target}`);
    }
  });
});

test('validates PUBLIC_ORIGIN normalization and rejects invalid config or malformed Origin', async () => {
  assert.throws(() => createApp({ publicOrigin: 'not-a-url' }), /PUBLIC_ORIGIN/);
  assert.throws(() => createApp({ publicOrigin: 'ftp://example.com' }), /PUBLIC_ORIGIN/);
  assert.throws(() => createApp({ trustProxyHops: '1abc' }), /TRUST_PROXY_HOPS/);
  assert.throws(() => createApp({ trustProxyHops: 9 }), /TRUST_PROXY_HOPS/);

  await withServer({ publicOrigin: 'https://cookies.example.com/' }, async ({ baseUrl }) => {
    const allowed = await sendOrder(baseUrl, validBody(), crypto.randomUUID(), 'https://cookies.example.com');
    assert.equal(allowed.status, 201);

    const wrongHost = await sendOrder(baseUrl, validBody(), crypto.randomUUID(), baseUrl);
    assert.equal(wrongHost.status, 403);

    const malformed = await sendOrder(baseUrl, validBody(), crypto.randomUUID(), 'not-a-valid-origin');
    assert.equal(malformed.status, 403);
  });
});

test('ignores spoofed proxy headers when trustProxyHops is 0', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await withServer({ trustProxyHops: 0 }, async ({ baseUrl }) => {
      const statuses = [];
      for (let index = 0; index < 6; index += 1) {
        const response = await fetch(`${baseUrl}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: baseUrl,
            'Idempotency-Key': crypto.randomUUID(),
            'X-Forwarded-For': `198.51.100.${index + 1}`,
            'X-Forwarded-Proto': 'https',
          },
          body: JSON.stringify(validBody()),
        });
        assert.equal(response.headers.get('strict-transport-security'), null);
        statuses.push(response.status);
      }
      assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
    });
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test('expires rate-limit buckets after 10 minutes and idempotency keys after 15 minutes', async (t) => {
  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  t.after(() => {
    Date.now = realNow;
  });

  await withServer({}, async ({ baseUrl }) => {
    const key = crypto.randomUUID();
    const first = await sendOrder(baseUrl, validBody(), key);
    const firstBody = await first.json();
    assert.equal(first.status, 201);

    for (let index = 0; index < 4; index += 1) {
      assert.equal((await sendOrder(baseUrl, validBody(), crypto.randomUUID())).status, 201);
    }
    assert.equal((await sendOrder(baseUrl, validBody(), crypto.randomUUID())).status, 429);

    fakeNow += 10 * 60 * 1000 + 1;
    const withinIdempotency = await sendOrder(baseUrl, validBody(), key);
    const withinBody = await withinIdempotency.json();
    assert.equal(withinIdempotency.status, 200);
    assert.equal(withinBody.orderNumber, firstBody.orderNumber);

    fakeNow += 5 * 60 * 1000 + 1;
    const afterExpiry = await sendOrder(baseUrl, validBody(), key);
    const afterBody = await afterExpiry.json();
    assert.equal(afterExpiry.status, 201);
    assert.notEqual(afterBody.orderNumber, firstBody.orderNumber);
  });
});

test('handles honeypot filled with invalid order data without leaking errors or storing idempotency', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const key = crypto.randomUUID();
    const botBody = { items: [], customer: {}, consent: false, website: 'http://spam.example' };
    const botResponse = await sendOrder(baseUrl, botBody, key);
    assert.equal(botResponse.status, 202);
    assert.deepEqual(await botResponse.json(), { ok: true });

    const realResponse = await sendOrder(baseUrl, validBody(), key);
    assert.equal(realResponse.status, 201);
  });
});

test('serves static assets with expected content types', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const css = await fetch(`${baseUrl}/css/styles.css`);
    const appJs = await fetch(`${baseUrl}/js/app.js`);
    const confirmJs = await fetch(`${baseUrl}/js/confirmation.js`);
    const waJs = await fetch(`${baseUrl}/js/whatsapp-link.js`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    assert.equal(appJs.status, 200);
    assert.match(appJs.headers.get('content-type'), /javascript/);
    assert.equal(confirmJs.status, 200);
    assert.match(confirmJs.headers.get('content-type'), /javascript/);
    assert.equal(waJs.status, 200);
    assert.match(waJs.headers.get('content-type'), /javascript/);
  });
});
