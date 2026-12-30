import { useEffect } from 'react';

let activeLocks = 0;
let previousOverflow = '';

/**
 * Блокирует прокрутку страницы, пока существует хотя бы одна
 * активная блокировка.
 *
 * @param {boolean} [locked=true] - Прокрутка заблокирована
 * @returns {void}
 */
export function useLockBodyScroll(locked = true) {
  useEffect(() => {
    if (!locked) return;

    if (activeLocks === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }

    activeLocks += 1;

    return () => {
      activeLocks -= 1;

      if (activeLocks === 0) {
        document.body.style.overflow = previousOverflow;
      }
    };
  }, [locked]);
}
