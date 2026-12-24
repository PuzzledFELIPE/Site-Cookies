(() => {
  'use strict';

  const STORAGE_KEY = 'cookies-artesanais-cart';
  const MAX_QUANTITY = 20;
  const elements = {
    panel: document.querySelector('#confirmation-panel'),
    title: document.querySelector('#confirmation-title'),
    items: document.querySelector('#confirmation-items'),
    total: document.querySelector('#confirmation-total'),
    cartError: document.querySelector('#cart-error'),
    form: document.querySelector('#order-form'),
    name: document.querySelector('#customer-name'),
    workplace: document.querySelector('#customer-workplace'),
    phone: document.querySelector('#customer-phone'),
    consent: document.querySelector('#privacy-consent'),
    honeypot: document.querySelector('#website'),
    formError: document.querySelector('#form-error'),
    submit: document.querySelector('#submit-order'),
    submitLabel: document.querySelector('.submit-label'),
    success: document.querySelector('#success-view'),
    successNumber: document.querySelector('#success-order-number'),
    openWhatsApp: document.querySelector('#open-whatsapp'),
    newOrder: document.querySelector('#new-order'),
    live: document.querySelector('#live-announcement'),
  };

  let items = [];
  let totalCents = 0;
  let idempotencyKey = null;
  let busy = false;

  function formatCurrency(cents) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
  }

  function announce(message) {
    elements.live.textContent = '';
    window.setTimeout(() => {
      elements.live.textContent = message;
    }, 20);
  }

  function createIdempotencyKey() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    if (!window.crypto || typeof window.crypto.getRandomValues !== 'function') {
      throw new Error('SECURE_RANDOM_UNAVAILABLE');
    }
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function loadSessionItems(products) {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      const saved = JSON.parse(raw || '[]');
      if (!Array.isArray(saved)) throw new Error('INVALID_CART');
      const valid = [];
      const seen = new Set();
      for (const entry of saved) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry) || seen.has(entry.id)) continue;
        if (!Number.isInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > MAX_QUANTITY) continue;
        const product = products.find((candidate) => candidate.id === entry.id);
        if (!product) continue;
        seen.add(entry.id);
        valid.push({ product, quantity: entry.quantity });
      }
      return valid;
    } catch {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return [];
    }
  }

  function renderSummary() {
    elements.items.replaceChildren();
    totalCents = 0;
    for (const item of items) {
      const subtotal = item.product.priceCents * item.quantity;
      totalCents += subtotal;
      const row = document.createElement('li');
      const description = document.createElement('span');
      description.textContent = `${item.quantity} × ${item.product.name}`;
      const amount = document.createElement('strong');
      amount.textContent = formatCurrency(subtotal);
      row.append(description, amount);
      elements.items.append(row);
    }
    elements.total.textContent = formatCurrency(totalCents);
  }

  function formatPhone(value) {
    const digits = value.replace(/\D/g, '').slice(0, 14);
    if (digits.length <= 2) return digits.length ? `(${digits}` : '';
    if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}${digits.slice(11)}`;
  }

  function validateForm() {
    const name = elements.name.value.normalize('NFC').trim().replace(/\s+/g, ' ');
    const workplace = elements.workplace.value;
    const rawPhone = elements.phone.value;
    const phone = rawPhone.replace(/\D/g, '');
    if (
      name.length < 2 ||
      name.length > 80 ||
      !/^[\p{L}\p{M} .'’\-]+$/u.test(name)
    ) {
      elements.name.setCustomValidity('Informe seu nome completo com 2 a 80 caracteres.');
      elements.name.reportValidity();
      elements.name.setCustomValidity('');
      return null;
    }
    if (!['GROB', 'A.C. Camargo'].includes(workplace)) {
      elements.workplace.setCustomValidity('Selecione GROB ou A.C. Camargo.');
      elements.workplace.reportValidity();
      elements.workplace.setCustomValidity('');
      return null;
    }
    if (!/^[\d ().\-]+$/.test(rawPhone) || !/^\d{10,11}$/.test(phone)) {
      elements.phone.setCustomValidity('Informe um telefone com DDD e 10 ou 11 dígitos.');
      elements.phone.reportValidity();
      elements.phone.setCustomValidity('');
      return null;
    }
    if (!elements.consent.checked) {
      elements.consent.setCustomValidity('É necessário aceitar o uso dos dados para enviar o pedido.');
      elements.consent.reportValidity();
      elements.consent.setCustomValidity('');
      return null;
    }
    return { name, workplace, phone };
  }

  function setSubmitting(isSubmitting) {
    busy = isSubmitting;
    elements.submit.disabled = isSubmitting;
    elements.submit.classList.toggle('is-loading', isSubmitting);
    elements.submit.setAttribute('aria-busy', String(isSubmitting));
    elements.submitLabel.textContent = isSubmitting ? 'Enviando seu pedido…' : 'Confirmar pedido';
  }

  async function submitOrder(event) {
    event.preventDefault();
    if (busy) return;
    const customer = validateForm();
    if (!customer) return;
    if (items.length === 0) {
      elements.formError.textContent = 'Seu carrinho está vazio. Volte ao catálogo para escolher seus cookies.';
      elements.formError.hidden = false;
      elements.formError.focus();
      return;
    }

    try {
      if (!idempotencyKey) idempotencyKey = createIdempotencyKey();
    } catch {
      elements.formError.textContent = 'Não foi possível iniciar o envio seguro. Atualize a página e tente novamente.';
      elements.formError.hidden = false;
      return;
    }

    const payload = {
      items: items.map(({ product, quantity }) => ({ id: product.id, quantity })),
      customer,
      consent: true,
      website: elements.honeypot.value,
    };
    elements.formError.hidden = true;
    const whatsappWindow = window.open('about:blank', '_blank');
    if (whatsappWindow) whatsappWindow.opener = null;
    setSubmitting(true);
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload),
        credentials: 'same-origin',
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok || typeof result.orderNumber !== 'string' || typeof result.message !== 'string') {
        const error = new Error('ORDER_FAILED');
        error.status = response.status;
        throw error;
      }
      const whatsappUrl = window.CookiesWhatsApp.createWhatsAppLink(result.message, customer.workplace);
      elements.openWhatsApp.href = whatsappUrl;
      elements.openWhatsApp.hidden = false;
      if (whatsappWindow && !whatsappWindow.closed) {
        whatsappWindow.location.replace(whatsappUrl);
      }
      elements.successNumber.textContent = result.orderNumber;
      elements.panel.hidden = true;
      elements.success.hidden = false;
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      elements.success.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      elements.newOrder.focus({ preventScroll: true });
      announce(whatsappWindow && !whatsappWindow.closed
        ? 'WhatsApp aberto com a mensagem pronta. Confira os dados e toque em enviar.'
        : 'Mensagem preparada. Use o botão Abrir WhatsApp, confira os dados e toque em enviar.');
      idempotencyKey = null;
    } catch (error) {
      if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.close();
      elements.formError.textContent = error && error.status === 429
        ? 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.'
        : 'Não foi possível enviar seu pedido agora. Confira sua conexão e tente novamente.';
      elements.formError.hidden = false;
      elements.formError.focus();
    } finally {
      setSubmitting(false);
    }
  }

  async function loadOrderSummary() {
    try {
      const response = await fetch('/api/products', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('CATALOG_UNAVAILABLE');
      const result = await response.json();
      if (!Array.isArray(result.products)) throw new Error('INVALID_CATALOG');
      items = loadSessionItems(result.products);
      renderSummary();
      if (items.length === 0) {
        elements.cartError.textContent = 'Seu carrinho está vazio ou expirou. Volte ao catálogo para escolher seus cookies.';
        elements.cartError.hidden = false;
        elements.submit.disabled = true;
      }
    } catch {
      elements.cartError.textContent = 'Não foi possível carregar o resumo do pedido. Atualize a página para tentar novamente.';
      elements.cartError.hidden = false;
      elements.submit.disabled = true;
    }
  }

  elements.form.addEventListener('submit', submitOrder);
  elements.phone.addEventListener('input', () => {
    const cursorAtEnd = elements.phone.selectionStart === elements.phone.value.length;
    elements.phone.value = formatPhone(elements.phone.value);
    if (cursorAtEnd) elements.phone.setSelectionRange(elements.phone.value.length, elements.phone.value.length);
    elements.phone.setCustomValidity('');
  });
  elements.newOrder.addEventListener('click', () => {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.location.assign('/');
  });
  elements.name.addEventListener('input', () => elements.name.setCustomValidity(''));
  elements.workplace.addEventListener('change', () => elements.workplace.setCustomValidity(''));
  elements.consent.addEventListener('change', () => elements.consent.setCustomValidity(''));

  loadOrderSummary();
})();
