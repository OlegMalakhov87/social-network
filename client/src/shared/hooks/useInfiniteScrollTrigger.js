import { useEffect, useRef } from 'react';

/**
 * Вызывает загрузку следующей страницы при появлении
 * элемента-наблюдателя в области прокрутки.
 *
 * @param {Object} params - Параметры наблюдения
 * @param {boolean} params.hasMore - Есть ли следующая страница
 * @param {boolean} params.isLoadingMore - Идёт ли загрузка
 * @param {Function} params.onLoadMore - Обработчик загрузки
 * @param {string} [params.rootMargin='300px'] - Отступ области наблюдения
 * @param {import('react').RefObject} [params.rootRef] - Контейнер прокрутки
 * @returns {import('react').RefObject} Ссылка на наблюдаемый элемент
 */
export const useInfiniteScrollTrigger = ({
  hasMore,
  isLoadingMore,
  onLoadMore,
  rootMargin = '300px',
  rootRef,
}) => {
  const triggerRef = useRef(null);

  useEffect(() => {
    const element = triggerRef.current;

    if (!element || !hasMore || isLoadingMore) return;

    const root = rootRef?.current ?? null;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          onLoadMore?.();
        }
      },
      {
        root,
        rootMargin,
        threshold: 0.1,
      }
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, onLoadMore, rootMargin, rootRef]);

  return triggerRef;
};
