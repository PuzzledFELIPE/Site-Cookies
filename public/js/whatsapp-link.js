(() => {
  'use strict';

  const WHATSAPP_NUMBERS_BY_WORKPLACE = new Map([
    ['GROB', '5511913740003'],
    ['A.C. Camargo', '5511972368160'],
  ]);

  function createWhatsAppLink(message, workplace) {
    if (typeof message !== 'string' || message.length === 0 || message.length > 2000) {
      throw new TypeError('Invalid WhatsApp message.');
    }

    const recipient = WHATSAPP_NUMBERS_BY_WORKPLACE.get(workplace);

    if (!recipient) {
      throw new TypeError('Invalid WhatsApp recipient.');
    }

    return `https://wa.me/${recipient}?text=${encodeURIComponent(message)}`;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { createWhatsAppLink };
  } else {
    window.CookiesWhatsApp = Object.freeze({ createWhatsAppLink });
  }
})();
