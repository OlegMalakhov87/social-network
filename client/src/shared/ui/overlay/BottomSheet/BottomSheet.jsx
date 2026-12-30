import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

import { useLockBodyScroll } from '../../../hooks';
import { trapTabFocus } from '../../../lib';
import { IconButton } from '../../../ui';

import styles from './BottomSheet.module.css';

/**
 * Отображает открытую панель и управляет её поведением.
 *
 * @param {Object} props - Свойства панели
 * @param {Function} props.onClose - Закрывает панель
 * @param {React.ReactNode} props.title - Заголовок
 * @param {string} props.titleId - Идентификатор заголовка
 * @param {React.ReactNode} props.headerActions - Действия в заголовке
 * @param {React.ReactNode} props.footer - Нижняя часть панели
 * @param {React.ReactNode} props.children - Содержимое панели
 * @returns {JSX.Element} Разметка панели
 */
const BottomSheetPanel = ({
  onClose,
  title,
  titleId,
  headerActions,
  footer,
  children,
}) => {
  const panelRef = useRef(null);
  const reduceMotion = useReducedMotion();

  useLockBodyScroll();

  useEffect(() => {
    const previousFocus = document.activeElement;

    panelRef.current?.focus();

    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;

      // Вложенное модальное окно должно закрываться отдельно.
      if (document.querySelector('[data-modal-overlay]')) return;

      // Сначала закрывается раскрытый список внутри панели.
      if (panelRef.current?.querySelector('[aria-expanded="true"]')) return;

      onClose?.();
    };

    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  const handleKeyDown = (event) => {
    if (document.querySelector('[data-modal-overlay]')) return;

    trapTabFocus(event, panelRef.current);
  };

  const duration = reduceMotion ? 0 : 0.25;

  return (
    <div className={styles.root} data-bottom-sheet-overlay>
      <motion.div
        className={styles.backdrop}
        data-testid="bottom-sheet-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration }}
        onClick={() => {
          if (!document.querySelector('[data-modal-overlay]')) {
            onClose?.();
          }
        }}
        aria-hidden="true"
      />

      <motion.section
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ duration, ease: 'easeOut' }}
        onKeyDown={handleKeyDown}
      >
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>

          {headerActions && (
            <div className={styles.headerActions}>{headerActions}</div>
          )}

          <IconButton
            icon="✕"
            variant="ghost"
            size="sm"
            onClick={onClose}
            ariaLabel="Закрыть панель"
          />
        </header>

        <div className={styles.content}>{children}</div>

        {footer && <footer className={styles.footer}>{footer}</footer>}
      </motion.section>
    </div>
  );
};

/**
 * Отображает выезжающую снизу модальную панель.
 *
 * @param {Object} props - Свойства компонента
 * @param {boolean} props.isOpen - Признак открытой панели
 * @param {Function} props.onClose - Обработчик закрытия
 * @param {React.ReactNode} props.title- Заголовок
 * @param {React.ReactNode} [props.headerActions] - Действия в заголовке
 * @param {React.ReactNode} [props.footer] - Закреплённая нижняя часть
 * @param {React.ReactNode} props.children - Содержимое
 * @returns {JSX.Element} Панель в портале
 */
export const BottomSheet = ({
  isOpen,
  onClose,
  title,
  headerActions,
  footer,
  children,
}) => {
  const titleId = useId();

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <BottomSheetPanel
          key="bottom-sheet"
          onClose={onClose}
          title={title}
          titleId={titleId}
          headerActions={headerActions}
          footer={footer}
        >
          {children}
        </BottomSheetPanel>
      )}
    </AnimatePresence>,
    document.body
  );
};
