import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { CommentForm, useFetchComments } from '../../../../features/comments';
import { SORT_OPTIONS } from '../../../../shared/config';
import { BottomSheet, Dropdown } from '../../../../shared/ui';
import { CommentsList } from '../comments-list/CommentsList';

import styles from './CommentsSection.module.css';

/**
 * Отображает список комментариев и форму отправки.
 *
 * @param {Object} props - Свойства содержимого
 * @param {string} props.targetType - Тип сущности
 * @param {number|string} props.targetId - Идентификатор сущности
 * @param {Object} props.currentUser - Текущий пользователь
 * @param {Function} props.onChange - Обновляет число комментариев
 * @param {string} props.sortKey - Ключ сортировки
 * @returns {JSX.Element} Содержимое панели
 */
const CommentsContent = ({
  targetType,
  targetId,
  currentUser,
  onChange,
  sortKey,
}) => {
  const bodyRef = useRef(null);
  const initializedRef = useRef(false);
  const scrollRestoreRef = useRef(null);
  const stickToBottomRef = useRef(true);

  const chronological = sortKey === 'dateDesc';

  const {
    comments,
    toggleLike,
    addComment,
    updateComment,
    deleteComment,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMore,
    refetch,
  } = useFetchComments({
    targetType,
    targetId,
    currentUserId: currentUser?.id,
    onChange,
    sortKey,
  });

  const handleScroll = () => {
    if (!chronological) return;

    const element = bodyRef.current;
    if (!element) return;

    const distanceToBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight;

    stickToBottomRef.current = distanceToBottom < 80;
  };

  const handleLoadOlder = useCallback(() => {
    const element = bodyRef.current;

    if (
      !element ||
      !initializedRef.current ||
      scrollRestoreRef.current ||
      !hasMore ||
      isLoading ||
      isLoadingMore
    ) {
      return;
    }

    scrollRestoreRef.current = {
      scrollHeight: element.scrollHeight,
      scrollTop: element.scrollTop,
    };

    void loadMore();
  }, [hasMore, isLoading, isLoadingMore, loadMore]);

  // Сбрасывает состояние прокрутки при изменении сортировки.
  useEffect(() => {
    initializedRef.current = false;
    scrollRestoreRef.current = null;
    stickToBottomRef.current = true;
  }, [sortKey]);

  // Ошибка загрузки не должна блокировать повторную попытку.
  useEffect(() => {
    if (error) {
      scrollRestoreRef.current = null;
    }
  }, [error]);

  useLayoutEffect(() => {
    const element = bodyRef.current;

    if (!element || !chronological || isLoading) return;

    const bottom = () =>
      Math.max(0, element.scrollHeight - element.clientHeight);

    // При первой загрузке показывает последние комментарии.
    if (!initializedRef.current) {
      if (comments.length === 0) return;

      element.scrollTop = bottom();
      initializedRef.current = true;
      return;
    }

    // Сохраняет видимые комментарии на месте после подгрузки истории.
    if (!isLoadingMore && scrollRestoreRef.current) {
      const snapshot = scrollRestoreRef.current;

      element.scrollTop =
        snapshot.scrollTop + element.scrollHeight - snapshot.scrollHeight;

      scrollRestoreRef.current = null;
      return;
    }

    // Не прокручивает список вниз, пока пользователь читает историю.
    if (!isLoadingMore && stickToBottomRef.current) {
      element.scrollTop = bottom();
    }
  }, [comments, chronological, isLoading, isLoadingMore]);

  return (
    <div className={styles.body}>
      <div
        className={styles.scrollContainer}
        ref={bodyRef}
        onScroll={handleScroll}
        data-testid="comments-scroll-container"
      >
        <CommentsList
          comments={comments}
          sortKey={sortKey}
          isLoading={isLoading}
          isLoadingMore={isLoadingMore}
          loadMore={chronological ? handleLoadOlder : loadMore}
          hasMore={hasMore}
          error={error}
          currentUser={currentUser}
          onEdit={updateComment}
          onDelete={deleteComment}
          toggleLike={toggleLike}
          onRetry={refetch}
          scrollRootRef={bodyRef}
        />
      </div>

      <div className={styles.commentComposer}>
        <CommentForm onSubmit={addComment} currentUser={currentUser} />
      </div>
    </div>
  );
};

/**
 * Отображает комментарии в выезжающей снизу панели.
 *
 * @param {Object} props - Свойства панели
 * @param {boolean} props.isOpen - Признак открытой панели
 * @param {string} props.targetType - Тип сущности
 * @param {number|string} props.targetId - Идентификатор сущности
 * @param {number} props.commentsCount - Общее количество комментариев
 * @param {Object} props.currentUser - Текущий пользователь
 * @param {Function} props.onChange - Обновляет число комментариев
 * @param {Function} props.onClose - Закрывает панель
 * @returns {JSX.Element} Панель комментариев
 */
export const CommentsSection = ({
  isOpen,
  targetType,
  targetId,
  commentsCount,
  currentUser,
  onChange,
  onClose,
}) => {
  const [sortSelection, setSortSelection] = useState({
    targetType,
    targetId,
    sortKey: 'dateDesc',
  });

  const sortKey =
    sortSelection.targetType === targetType &&
    sortSelection.targetId === targetId
      ? sortSelection.sortKey
      : 'dateDesc';

  const setSortKey = (nextSortKey) => {
    setSortSelection({
      targetType,
      targetId,
      sortKey: nextSortKey,
    });
  };

  useEffect(() => {
    if (targetType == null || targetId == null) return;

    setSortSelection((previous) => {
      if (
        previous.targetType === targetType &&
        previous.targetId === targetId
      ) {
        return previous;
      }

      return {
        targetType,
        targetId,
        sortKey: 'dateDesc',
      };
    });
  }, [targetType, targetId]);

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <>
          Комментарии
          {Number.isInteger(commentsCount) && commentsCount >= 0 && (
            <span className={styles.commentCount} aria-hidden="true">
              {commentsCount}
            </span>
          )}
        </>
      }
      headerActions={
        <Dropdown
          options={SORT_OPTIONS}
          currentSort={sortKey}
          onChange={setSortKey}
        />
      }
    >
      {isOpen && (
        <CommentsContent
          key={`${targetType}:${targetId}`}
          targetType={targetType}
          targetId={targetId}
          currentUser={currentUser}
          onChange={onChange}
          sortKey={sortKey}
        />
      )}
    </BottomSheet>
  );
};
