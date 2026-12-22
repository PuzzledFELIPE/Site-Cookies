const test = require('node:test');
const assert = require('node:assert/strict');
const { createWhatsAppLink } = require('../public/js/whatsapp-link');

test('builds an encoded wa.me link with the preformatted personal order message', () => {
  const message = [
    'Novo pedido #COOKIE-TEST-ABC123',
    'Itens:',
    '  • 2x Nutella — R$ 20,00',
    'Total: R$ 20,00',
    'Cliente: Ana Silva',
    'Trabalha em: GROB',
    'Telefone: (11) 91234-5678',
  ].join('\n');
  const link = new URL(createWhatsAppLink(message, 'GROB'));

  assert.equal(link.protocol, 'https:');
  assert.equal(link.hostname, 'wa.me');
  assert.equal(link.pathname, '/5511913740003');
  assert.equal(link.hash, '');
  assert.equal(Array.from(link.searchParams.keys()).join(','), 'text');
  assert.equal(link.searchParams.get('text'), message);
});

test('routes A.C. Camargo to its designated WhatsApp number', () => {
  const link = new URL(createWhatsAppLink('Pedido', 'A.C. Camargo'));
  assert.equal(link.pathname, '/5511972368160');
});

test('rejects invalid messages and workplaces', () => {
  assert.throws(() => createWhatsAppLink('', 'GROB'), TypeError);
  assert.throws(() => createWhatsAppLink(null, 'GROB'), TypeError);
  assert.throws(() => createWhatsAppLink('x'.repeat(2001), 'GROB'), TypeError);
  assert.throws(() => createWhatsAppLink('Pedido', 'Empresa desconhecida'), TypeError);
  assert.throws(() => createWhatsAppLink('Pedido', '__proto__'), TypeError);
  assert.throws(() => createWhatsAppLink('Pedido', 'constructor'), TypeError);
  assert.throws(() => createWhatsAppLink('Pedido', null), TypeError);
});

test('accepts max-length message and safely encodes special URL characters', () => {
  const maxLink = new URL(createWhatsAppLink('x'.repeat(2000), 'GROB'));
  assert.equal(maxLink.searchParams.get('text').length, 2000);

  const tricky = 'Pedido & café #1 + 100%? <script>alert(1)</script> javascript:alert(1)\n🍪';
  const encoded = new URL(createWhatsAppLink(tricky, 'A.C. Camargo'));
  assert.equal(encoded.protocol, 'https:');
  assert.equal(encoded.hostname, 'wa.me');
  assert.equal(encoded.hash, '');
  assert.equal(Array.from(encoded.searchParams.keys()).join(','), 'text');
  assert.equal(encoded.searchParams.get('text'), tricky);
});
