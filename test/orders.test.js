const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createWhatsAppMessage,
  formatBRL,
  validateOrder,
} = require('../src/orders');

function validBody() {
  return {
    items: [
      { id: 'tradicional', quantity: 2 },
      { id: 'nutella', quantity: 1 },
    ],
    customer: {
      name: 'Ana Silva',
      workplace: 'GROB',
      phone: '(11) 99999-1234',
    },
    consent: true,
    website: '',
  };
}

test('validates order and calculates authoritative integer-cent totals', () => {
  const result = validateOrder(validBody());
  assert.deepEqual(result.errors, []);
  assert.equal(result.order.items[0].unitPriceCents, 800);
  assert.equal(result.order.items[0].subtotalCents, 1600);
  assert.equal(result.order.totalCents, 2600);
  assert.equal(formatBRL(result.order.totalCents), 'R$ 26,00');
});

test('rejects forged prices, unknown IDs, duplicates, extra properties and invalid quantities', () => {
  const forged = validBody();
  forged.items[0].priceCents = 1;
  assert.ok(validateOrder(forged).errors.includes('unexpected-item-fields'));

  const unknown = validBody();
  unknown.items = [{ id: 'nao-existe', quantity: 1 }];
  assert.ok(validateOrder(unknown).errors.includes('invalid-product'));

  const duplicate = validBody();
  duplicate.items = [
    { id: 'tradicional', quantity: 1 },
    { id: 'tradicional', quantity: 2 },
  ];
  assert.ok(validateOrder(duplicate).errors.includes('invalid-product'));

  for (const quantity of [0, 21, 1.5, '2']) {
    const invalid = validBody();
    invalid.items = [{ id: 'tradicional', quantity }];
    assert.ok(validateOrder(invalid).errors.includes('invalid-quantity'));
  }
});

test('rejects missing consent and invalid customer fields', () => {
  const noConsent = validBody();
  noConsent.consent = false;
  assert.ok(validateOrder(noConsent).errors.includes('consent-required'));

  for (const phone of ['123', '123456789012', 'abcdefghij']) {
    const invalid = validBody();
    invalid.customer.phone = phone;
    assert.ok(validateOrder(invalid).errors.includes('invalid-phone'));
  }

  const injection = validBody();
  injection.customer.name = '<script>alert(1)</script>';
  assert.ok(validateOrder(injection).errors.includes('invalid-name'));

  const incompleteName = validBody();
  incompleteName.customer.name = 'A';
  assert.ok(validateOrder(incompleteName).errors.includes('invalid-name'));

});

test('accepts only the two supported workplaces', () => {
  const minimums = validBody();
  minimums.customer.name = 'Al';
  minimums.customer.workplace = 'GROB';
  minimums.customer.phone = '1191234567';
  minimums.items = [{ id: 'tradicional', quantity: 1 }];
  assert.deepEqual(validateOrder(minimums).errors, []);

  const maximums = validBody();
  maximums.customer.name = `A ${'B'.repeat(78)}`;
  maximums.customer.workplace = 'A.C. Camargo';
  maximums.customer.phone = '11912345678';
  maximums.items = [{ id: 'tradicional', quantity: 20 }];
  assert.deepEqual(validateOrder(maximums).errors, []);

  maximums.customer.name = `A ${'B'.repeat(79)}`;
  assert.ok(validateOrder(maximums).errors.includes('invalid-name'));
  maximums.customer.name = 'Ana Silva';
  for (const workplace of ['Empresa desconhecida', 'grob', 'A.C Camargo', '<script>', 'GROB\n', ' GROB ', '__proto__']) {
    maximums.customer.workplace = workplace;
    assert.ok(validateOrder(maximums).errors.includes('invalid-workplace'));
  }
});

test('sanitizes line breaks before preparing the WhatsApp message', () => {
  const body = validBody();
  body.customer.name = 'Ana\nPedido falso';
  body.customer.workplace = 'GROB';
  const result = validateOrder(body);
  assert.deepEqual(result.errors, []);
  const message = createWhatsAppMessage(result.order, 'COOKIE-TEST-ABC123');
  assert.match(message, /Novo pedido #COOKIE-TEST-ABC123/);
  assert.match(message, /Itens:\n  • 2x Tradicional — R\$ 16,00\n  • 1x Nutella — R\$ 10,00/);
  assert.match(message, /Cliente: Ana Pedido falso/);
  assert.match(message, /Trabalha em: GROB/);
  assert.match(message, /Telefone: \(11\) 99999-1234/);
  assert.equal(message.includes('\r'), false);
  assert.match(message, /Total: R\$ 26,00/);
});

test('formats the WhatsApp message like the provided order example', () => {
  const body = validBody();
  body.items = [
    { id: 'tradicional', quantity: 2 },
    { id: 'churros', quantity: 1 },
    { id: 'nutella', quantity: 3 },
  ];
  body.customer = {
    name: 'Felipe',
    workplace: 'GROB',
    phone: '11913740003',
  };
  const result = validateOrder(body);
  assert.deepEqual(result.errors, []);
    assert.equal(
    createWhatsAppMessage(result.order, 'COOKIE-TEST-BEE1A5'),
    [
      'Novo pedido #COOKIE-TEST-BEE1A5',
      'Itens:',
      '  • 2x Tradicional — R$ 16,00',
      '  • 1x Churros — R$ 9,00',
      '  • 3x Nutella — R$ 30,00',
      'Total: R$ 55,00',
      '',
      'Cliente: Felipe',
      'Trabalha em: GROB',
      'Telefone: (11) 91374-0003',
    ].join('\n'),
  );
});

test('rejects phone smuggling and non-phone formatting characters', () => {
  for (const phone of ['11999991234<script>', '11999991234abc', '11\n999991234', '11999991234;drop']) {
    const invalid = validBody();
    invalid.customer.phone = phone;
    assert.ok(validateOrder(invalid).errors.includes('invalid-phone'), `expected invalid-phone for ${phone}`);
  }
  const formatted = validBody();
  formatted.customer.phone = '(11) 99999-1234';
  assert.deepEqual(validateOrder(formatted).errors, []);
  formatted.customer.phone = '11.99999.1234';
  assert.deepEqual(validateOrder(formatted).errors, []);
});

test('handles malformed types, unicode edge cases, honeypot bounds and max catalog total', () => {
  for (const badBody of [null, undefined, [], 'text', 42]) {
    assert.ok(validateOrder(badBody).errors.includes('invalid-body'));
  }

  const badConsent = validBody();
  badConsent.consent = 'true';
  assert.ok(validateOrder(badConsent).errors.includes('consent-required'));

  const missingHoneypot = validBody();
  delete missingHoneypot.website;
  assert.ok(validateOrder(missingHoneypot).errors.includes('invalid-honeypot'));

  const longHoneypot = validBody();
  longHoneypot.website = 'x'.repeat(201);
  assert.ok(validateOrder(longHoneypot).errors.includes('invalid-honeypot'));

  const whitespaceHoneypot = validBody();
  whitespaceHoneypot.website = '   ';
  assert.deepEqual(validateOrder(whitespaceHoneypot).errors, []);

  const emptyItems = validBody();
  emptyItems.items = [];
  assert.ok(validateOrder(emptyItems).errors.includes('invalid-items'));

  const tooManyItems = validBody();
  tooManyItems.items = [
    { id: 'tradicional', quantity: 1 },
    { id: 'churros', quantity: 1 },
    { id: 'nutella', quantity: 1 },
    { id: 'red-velvet', quantity: 1 },
    { id: 'extra', quantity: 1 },
  ];
  assert.ok(validateOrder(tooManyItems).errors.includes('invalid-items'));

  const badQuantities = [-1, Number.NaN, Number.POSITIVE_INFINITY, null];
  for (const quantity of badQuantities) {
    const body = validBody();
    body.items = [{ id: 'tradicional', quantity }];
    assert.ok(validateOrder(body).errors.includes('invalid-quantity'));
  }

  const badNames = ['Ana\u202ESilva', 'Ana\u200BSilva', 123, null];
  for (const name of badNames) {
    const body = validBody();
    body.customer.name = name;
    assert.ok(validateOrder(body).errors.includes('invalid-name'));
  }

  const accented = validBody();
  accented.customer.name = "Maria D'A\u0301vila-Sa\u0301";
  assert.deepEqual(validateOrder(accented).errors, []);
  assert.equal(validateOrder(accented).order.customer.name, "Maria D'Ávila-Sá");

  const maxOrder = validBody();
  maxOrder.items = [
    { id: 'tradicional', quantity: 20 },
    { id: 'churros', quantity: 20 },
    { id: 'nutella', quantity: 20 },
    { id: 'red-velvet', quantity: 20 },
  ];
  const maxResult = validateOrder(maxOrder);
  assert.deepEqual(maxResult.errors, []);
  assert.equal(maxResult.order.totalCents, 74000);
  assert.equal(formatBRL(maxResult.order.totalCents), 'R$ 740,00');
});
