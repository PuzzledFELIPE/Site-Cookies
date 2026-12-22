const crypto = require('node:crypto');
const { productsById } = require('./catalog');

const MAX_QUANTITY = 20;
const MAX_NAME_LENGTH = 80;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g;
const ALLOWED_NAME_CHARACTERS = /^[\p{L}\p{M} .'’\-]+$/u;
const ALLOWED_PHONE_CHARACTERS = /^[\d ().\-]+$/;
const ALLOWED_WORKPLACES = new Set(['GROB', 'A.C. Camargo']);

function cleanText(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .replace(CONTROL_CHARACTERS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function validateOrder(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: ['invalid-body'] };
  }

  const allowedTopLevel = new Set(['items', 'customer', 'consent', 'website']);
  if (Object.keys(body).some((key) => !allowedTopLevel.has(key))) {
    errors.push('unexpected-fields');
  }

  if (typeof body.website !== 'string' || body.website.length > 200) {
    errors.push('invalid-honeypot');
  } else if (body.website.trim() !== '') {
    errors.push('honeypot-filled');
  }

  if (body.consent !== true) errors.push('consent-required');
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > productsById.size) {
    errors.push('invalid-items');
  }

  const items = [];
  const seenIds = new Set();
  if (Array.isArray(body.items)) {
    for (const item of body.items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        errors.push('invalid-item');
        continue;
      }
      if (Object.keys(item).some((key) => key !== 'id' && key !== 'quantity')) {
        errors.push('unexpected-item-fields');
      }
      // Resolve prices only from the server-owned catalog; the browser sends no amounts.
      const product = typeof item.id === 'string' ? productsById.get(item.id) : undefined;
      if (!product || seenIds.has(item.id)) {
        errors.push('invalid-product');
        continue;
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_QUANTITY) {
        errors.push('invalid-quantity');
        continue;
      }
      seenIds.add(item.id);
      items.push({
        id: product.id,
        name: product.name,
        quantity: item.quantity,
        unitPriceCents: product.priceCents,
        subtotalCents: product.priceCents * item.quantity,
      });
    }
  }

  const customer = body.customer;
  if (!customer || typeof customer !== 'object' || Array.isArray(customer)) {
    errors.push('invalid-customer');
  } else {
    const allowedCustomerFields = new Set(['name', 'workplace', 'phone']);
    if (Object.keys(customer).some((key) => !allowedCustomerFields.has(key))) {
      errors.push('unexpected-customer-fields');
    }
  }

  let normalizedCustomer = null;
  if (customer && typeof customer === 'object' && !Array.isArray(customer)) {
    const name = cleanText(customer.name);
    const workplace = cleanText(customer.workplace);
    const rawPhone = typeof customer.phone === 'string' ? customer.phone : '';
    const phone = rawPhone.replace(/\D/g, '');
    if (
      name.length < 2 ||
      name.length > MAX_NAME_LENGTH ||
      !ALLOWED_NAME_CHARACTERS.test(name)
    ) {
      errors.push('invalid-name');
    }
    if (typeof customer.workplace !== 'string' || !ALLOWED_WORKPLACES.has(customer.workplace)) {
      errors.push('invalid-workplace');
    }
    if (!ALLOWED_PHONE_CHARACTERS.test(rawPhone) || !/^\d{10,11}$/.test(phone)) errors.push('invalid-phone');
    normalizedCustomer = { name, workplace, phone };
  }

  if (errors.length > 0) return { errors };
  return {
    errors: [],
    order: {
      items,
      customer: normalizedCustomer,
      totalCents: items.reduce((sum, item) => sum + item.subtotalCents, 0),
    },
  };
}

function formatBRL(cents) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

function makeOrderNumber(now = new Date()) {
  const date = now.toISOString().slice(2, 10).replace(/-/g, '');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `COOKIE-${date}-${suffix}`;
}

function createWhatsAppMessage(order, orderNumber) {
  // Build plain text only from validated fields and catalog names; never interpolate HTML.
  const safeName = cleanText(order.customer.name);
  const safeWorkplace = cleanText(order.customer.workplace);
  const digits = order.customer.phone.replace(/\D/g, '');
  const safePhone = digits.length === 11
    ? `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`
    : `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  const itemSummary = order.items.map((item) =>
    `  • ${item.quantity}x ${cleanText(item.name)} — ${formatBRL(item.subtotalCents)}`,
  );
  return [
    `Novo pedido #${orderNumber}`,
    'Itens:',
    ...itemSummary,
    `Total: ${formatBRL(order.totalCents)}`,
    '',
    `Cliente: ${safeName}`,
    `Trabalha em: ${safeWorkplace}`,
    `Telefone: ${safePhone}`,
  ].join('\n');
}

module.exports = {
  MAX_QUANTITY,
  cleanText,
  createWhatsAppMessage,
  formatBRL,
  makeOrderNumber,
  validateOrder,
};
