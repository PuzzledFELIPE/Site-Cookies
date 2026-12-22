(() => {
  'use strict';

  const STORAGE_KEY = 'cookies-artesanais-cart';
  const MAX_QUANTITY = 20;
  const icons = {
    tradicional: '🍪',
    churros: '🥖',
    nutella: '🍯',
    'red-velvet': '🍰',
  };
  const elements = {
    productGrid: document.querySelector('#product-grid'),
    catalogStatus: document.querySelector('#catalog-status'),
    cartDetails: document.querySelector('#cart-details'),
    cartItems: document.querySelector('#cart-items'),
    cartCount: document.querySelector('#cart-item-count'),
    cartTotal: document.querySelector('#cart-total'),
    fixedCart: document.querySelector('#fixed-cart-button'),
    fixedCartCount: document.querySelector('#fixed-cart-count'),
    checkout: document.querySelector('#checkout-button'),
    emptyWarning: document.querySelector('#empty-cart-warning'),
    live: document.querySelector('#live-announcement'),
  };

  let products = [];
  let cart = new Map();
  let cartBounceTimer;

  function formatCurrency(cents) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
  }

  function announce(message) {
    elements.live.textContent = '';
    window.setTimeout(() => {
      elements.live.textContent = message;
    }, 20);
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function saveCart() {
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(Array.from(cart, ([id, quantity]) => ({ id, quantity }))),
      );
    } catch {
      announce('Não foi possível guardar o carrinho nesta sessão.');
    }
  }

  function restoreCart() {
    try {
      const stored = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(stored)) return;
      for (const entry of stored) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        if (!products.some((product) => product.id === entry.id)) continue;
        if (!Number.isInteger(entry.quantity) || entry.quantity < 1 || cart.has(entry.id)) continue;
        cart.set(entry.id, Math.min(entry.quantity, MAX_QUANTITY));
      }
      saveCart();
    } catch {
      cart.clear();
      try {
        window.sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        announce('O armazenamento da sessão não está disponível.');
      }
    }
  }

  function makeButton(text, className, label, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', onClick);
    return button;
  }

  function makeQuantityControls(product, quantity, compact) {
    const controls = document.createElement('div');
    controls.className = compact ? 'quantity-controls product-quantity-controls' : 'quantity-controls';
    controls.setAttribute('aria-label', `Quantidade de ${product.name}`);

    const decrement = makeButton('−', 'quantity-button', `Diminuir ${product.name}`, () => changeQuantity(product.id, -1));
    decrement.disabled = quantity <= 1;
    const badge = document.createElement('span');
    badge.className = compact ? 'quantity-badge' : 'quantity-value';
    badge.textContent = String(quantity);
    badge.setAttribute('aria-label', `${quantity} unidades de ${product.name}`);
    const increment = makeButton('+', 'quantity-button', `Aumentar ${product.name}`, () => changeQuantity(product.id, 1));
    increment.disabled = quantity >= MAX_QUANTITY;
    controls.append(decrement, badge, increment);
    return controls;
  }

  function renderProducts() {
    elements.productGrid.replaceChildren();
    for (const product of products) {
      const quantity = cart.get(product.id) || 0;
      const card = document.createElement('article');
      card.className = 'product-card';
      card.dataset.productId = product.id;

      const photoFrame = document.createElement('div');
      photoFrame.className = 'product-photo-frame';
      const image = document.createElement('img');
      image.className = 'product-photo';
      image.src = product.image;
      image.alt = product.imageAlt;
      image.loading = 'lazy';
      image.width = 480;
      image.height = 360;
      photoFrame.append(image);

      const content = document.createElement('div');
      content.className = 'product-content';
      const titleRow = document.createElement('div');
      titleRow.className = 'product-title-row';
      const icon = document.createElement('span');
      icon.className = 'product-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = icons[product.id] || '🍪';
      const title = document.createElement('h3');
      title.className = 'product-title';
      const titleButton = document.createElement('button');
      titleButton.type = 'button';
      titleButton.className = 'product-title-select';
      titleButton.textContent = product.name;
      titleButton.setAttribute('aria-label', `Cookie ${product.name}: adicionar ao carrinho`);
      titleButton.addEventListener('click', () => addProduct(product.id));
      title.append(titleButton);
      titleRow.append(icon, title);

      const description = document.createElement('p');
      description.className = 'product-description';
      description.textContent = product.description;
      const bottom = document.createElement('div');
      bottom.className = 'product-bottom';
      const price = document.createElement('span');
      price.className = 'price-pill';
      price.textContent = formatCurrency(product.priceCents);
      bottom.append(price);
      if (quantity > 0) {
        bottom.append(makeQuantityControls(product, quantity, true));
        bottom.append(makeButton('Remover', 'remove-button', `Remover ${product.name} do carrinho`, () => removeProduct(product.id)));
      } else {
        bottom.append(makeButton('Adicionar', 'button button-add', `Adicionar ${product.name} ao carrinho`, () => addProduct(product.id)));
      }
      content.append(titleRow, description, bottom);
      card.append(photoFrame, content);
      elements.productGrid.append(card);
    }
    elements.productGrid.setAttribute('aria-busy', 'false');
  }

  function renderCart() {
    elements.cartItems.replaceChildren();
    let totalCents = 0;
    let totalQuantity = 0;

    for (const product of products) {
      const quantity = cart.get(product.id);
      if (!quantity) continue;
      const subtotal = quantity * product.priceCents;
      totalCents += subtotal;
      totalQuantity += quantity;
      const row = document.createElement('li');
      row.className = 'cart-row';
      const itemInfo = document.createElement('div');
      itemInfo.className = 'cart-item-info';
      const itemName = document.createElement('span');
      itemName.className = 'cart-item-name';
      itemName.textContent = product.name;
      const itemSubtotal = document.createElement('span');
      itemSubtotal.className = 'cart-item-subtotal';
      itemSubtotal.textContent = formatCurrency(subtotal);
      itemInfo.append(itemName, itemSubtotal);
      const remove = makeButton('Remover', 'remove-button', `Remover ${product.name} do carrinho`, () => removeProduct(product.id));
      row.append(itemInfo, makeQuantityControls(product, quantity, false), remove);
      elements.cartItems.append(row);
    }

    elements.cartDetails.hidden = cart.size === 0;
    elements.cartTotal.textContent = formatCurrency(totalCents);
    elements.cartCount.textContent = `${totalQuantity} ${totalQuantity === 1 ? 'unidade' : 'unidades'}`;
    elements.fixedCartCount.textContent = String(totalQuantity);
    elements.fixedCart.setAttribute('aria-label', `Ver carrinho, ${totalQuantity} ${totalQuantity === 1 ? 'item' : 'itens'}`);
    elements.checkout.disabled = totalQuantity === 0;
    elements.emptyWarning.hidden = totalQuantity !== 0;
    renderProducts();
  }

  function animateSelection(id) {
    if (reducedMotion()) return;
    const card = Array.from(elements.productGrid.children).find((element) => element.dataset.productId === id);
    if (!card) return;
    card.classList.add('is-selected');
    window.setTimeout(() => card.classList.remove('is-selected'), 620);

    const source = card.querySelector('.product-photo-frame').getBoundingClientRect();
    const target = elements.fixedCart.getBoundingClientRect();
    const startX = source.left + source.width / 2;
    const startY = source.top + source.height / 2;
    const endX = target.left + target.width / 2;
    const endY = target.top + target.height / 2;
    const cookie = document.createElement('span');
    cookie.className = 'flying-cookie';
    cookie.textContent = '🍪';
    cookie.setAttribute('aria-hidden', 'true');
    document.body.append(cookie);
    if (typeof cookie.animate === 'function') {
      const flight = cookie.animate([
        { transform: `translate(${startX}px, ${startY}px) translate(-50%, -50%) scale(1)`, opacity: 1 },
        { transform: `translate(${endX}px, ${endY}px) translate(-50%, -50%) scale(.35)`, opacity: .15 },
      ], { duration: 600, easing: 'cubic-bezier(.2,.8,.25,1)' });
      flight.onfinish = () => cookie.remove();
      flight.oncancel = () => cookie.remove();
    } else {
      cookie.remove();
    }

    elements.fixedCart.classList.remove('cart-bounce');
    void elements.fixedCart.offsetWidth;
    elements.fixedCart.classList.add('cart-bounce');
    window.clearTimeout(cartBounceTimer);
    cartBounceTimer = window.setTimeout(() => elements.fixedCart.classList.remove('cart-bounce'), 620);
  }

  function addProduct(id) {
    const product = products.find((candidate) => candidate.id === id);
    if (!product) return;
    const current = cart.get(id) || 0;
    if (current >= MAX_QUANTITY) {
      announce(`Você já escolheu o máximo de ${MAX_QUANTITY} unidades de ${product.name}.`);
      return;
    }
    cart.set(id, current + 1);
    saveCart();
    renderCart();
    animateSelection(id);
    announce(`Cookie ${product.name} adicionado ao carrinho. Quantidade: ${current + 1}.`);
  }

  function changeQuantity(id, amount) {
    const current = cart.get(id);
    if (!current) return;
    const next = Math.min(MAX_QUANTITY, Math.max(1, current + amount));
    cart.set(id, next);
    saveCart();
    renderCart();
    const product = products.find((candidate) => candidate.id === id);
    if (product) announce(`Quantidade de ${product.name}: ${next}.`);
  }

  function removeProduct(id) {
    const product = products.find((candidate) => candidate.id === id);
    cart.delete(id);
    saveCart();
    renderCart();
    if (product) announce(`${product.name} removido do carrinho.`);
  }

  async function loadCatalog() {
    try {
      const response = await fetch('/api/products', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('CATALOG_UNAVAILABLE');
      const result = await response.json();
      if (!Array.isArray(result.products) || result.products.length < 1) throw new Error('INVALID_CATALOG');
      products = result.products.filter((product) =>
        product &&
        typeof product.id === 'string' &&
        typeof product.name === 'string' &&
        Number.isSafeInteger(product.priceCents) &&
        product.priceCents > 0 &&
        typeof product.image === 'string' &&
        product.image.startsWith('/images/'),
      );
      if (products.length !== result.products.length) throw new Error('INVALID_CATALOG');
      restoreCart();
      renderCart();
      elements.catalogStatus.textContent = 'Catálogo carregado.';
    } catch {
      elements.productGrid.setAttribute('aria-busy', 'false');
      elements.productGrid.textContent = 'Não foi possível carregar o catálogo. Atualize a página para tentar novamente.';
      elements.catalogStatus.textContent = 'O catálogo não está disponível.';
    }
  }

  elements.fixedCart.addEventListener('click', () => {
    if (cart.size === 0) {
      announce('Seu carrinho está vazio. Escolha um sabor para continuar.');
      document.querySelector('#catalog-title').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
      return;
    }
    elements.cartDetails.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    elements.cartItems.querySelector('.remove-button')?.focus({ preventScroll: true });
  });
  elements.checkout.addEventListener('click', () => {
    if (cart.size === 0) {
      announce('Seu carrinho está vazio. Escolha um sabor para continuar.');
      return;
    }
    window.location.assign('/confirmacao.html');
  });

  loadCatalog();
})();
