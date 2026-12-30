const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  'video[controls]:not([tabindex="-1"])',
  'audio[controls]:not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Удерживает переходы по Tab внутри заданного контейнера.
 *
 * @param {KeyboardEvent} event - Событие клавиатуры
 * @param {HTMLElement|null} container - Контейнер диалога
 * @returns {void}
 */
export const trapTabFocus = (event, container) => {
  if (event.key !== 'Tab' || !container) return;

  const focusable = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (!first) {
    event.preventDefault();
    container.focus();
    return;
  }

  const active = document.activeElement;

  if (!container.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }

  if (active === container) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }

  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
};
