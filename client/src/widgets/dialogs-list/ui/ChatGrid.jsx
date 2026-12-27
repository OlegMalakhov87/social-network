import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Message } from '../../../entities/dialog';
import { normalizeSharedMessage } from '../../../entities/shared-entity';
import { MessageForm } from '../../../features/dialogs';
import { useShareEntity } from '../../../features/shared-entities';
import { useInfiniteScrollTrigger, useNotify } from '../../../shared/hooks';
import { getApiErrorDisplay } from '../../../shared/lib';
import {
  Button,
  ConfirmDialog,
  ContentState,
  EntityHeader,
  EntityMeta,
  IconButton,
  InfiniteScrollFooter,
} from '../../../shared/ui';

import styles from './ChatGrid.module.css';

/**
 * Отображает переписку с выбранным пользователем.
 *
 * @param {Object} props - Свойства компонента
 * @param {Array<Object>} [props.messages=[]] - Список сообщений
 * @param {number} props.currentUserId - Идентификатор текущего пользователя
 * @param {Object} props.selectedUser - Выбранный пользователь
 * @param {boolean} props.isLoadingMessages - Признак загрузки сообщений
 * @param {boolean} props.isLoadingMore - Признак загрузки следующей страницы
 * @param {boolean} props.hasMore - Признак наличия следующей страницы
 * @param {Error|string|null} props.messagesError - Ошибка загрузки сообщений
 * @param {Error|string|null} props.userError - Ошибка загрузки пользователя
 * @param {Function} props.loadMore - Обработчик загрузки следующей страницы
 * @param {Function} props.onRetry - Обработчик повторной загрузки
 * @param {boolean} props.isLoadingUser - Признак загрузки пользователя
 * @param {Function} props.onSendMessage - Обработчик отправки сообщения
 * @param {Function} props.onDeleteMessage - Обработчик удаления сообщения
 * @param {Function} props.onUpdateMessage - Обработчик обновления сообщения
 * @param {boolean} [props.isSharedPending=false] - Материал ожидает подтверждения отправки
 * @param {boolean} [props.showSharedRetry=false] - Показывает повторную пересылку
 * @param {string|null} [props.sharedSendError] - Причина ошибки пересылки
 * @param {boolean} [props.isRetryingShared=false] - Выполняется повторная отправка
 * @param {Function} [props.onRetryShared] - Повторяет пересылку
 * @param {Function} [props.onCancelShared] - Отменяет пересылку
 * @param {Function} props.onToggleLike - Обработчик переключения отметки «нравится»
 * @param {Function} props.onBack - Обработчик возврата к списку диалогов
 * @param {Function} props.onPlayMedia - Обработчик воспроизведения медиа
 * @param {Function} [props.markAsRead] - Обработчик отметки сообщений прочитанными
 * @param {Function} [props.onClearChat] - Обработчик очистки переписки
 * @param {boolean} props.partnerOnline - Признак нахождения собеседника в сети
 * @returns {JSX.Element} Разметка переписки.
 */
export const ChatGrid = ({
  messages = [],
  currentUserId,
  selectedUser,
  isLoadingMessages,
  isLoadingMore,
  hasMore,
  messagesError,
  userError,
  loadMore,
  onRetry,
  isLoadingUser,
  onSendMessage,
  onDeleteMessage,
  onUpdateMessage,
  isSharedPending = false,
  showSharedRetry = false,
  sharedSendError = null,
  isRetryingShared = false,
  onRetryShared,
  onCancelShared,
  onToggleLike,
  onBack,
  onPlayMedia,
  markAsRead,
  onClearChat,
  partnerOnline,
}) => {
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);
  const [isClearingChat, setIsClearingChat] = useState(false);

  const navigate = useNavigate();
  const notify = useNotify();

  /**
   * Открывает окно подтверждения очистки переписки.
   */
  const handleOpenClearDialog = () => {
    if (typeof onClearChat === 'function') {
      setIsClearDialogOpen(true);
    }
  };

  /**
   * Закрывает окно подтверждения, если очистка не выполняется.
   */
  const handleCloseClearDialog = () => {
    if (!isClearingChat) {
      setIsClearDialogOpen(false);
    }
  };

  /**
   * Очищает переписку после подтверждения пользователя.
   */
  const handleConfirmClearChat = async () => {
    if (
      !selectedUser?.id ||
      typeof onClearChat !== 'function' ||
      isClearingChat
    ) {
      return;
    }

    setIsClearingChat(true);

    try {
      const result = await onClearChat(selectedUser.id);

      if (result === false) {
        notify.error('Не удалось очистить переписку');
        return;
      }

      setIsClearDialogOpen(false);
    } catch (error) {
      notify.error(getApiErrorDisplay(error, 'Не удалось очистить переписку'));
    } finally {
      setIsClearingChat(false);
    }
  };

  const messagesListRef = useRef(null);
  const scrollRestoreRef = useRef(null);
  const currentDialogRef = useRef(null);
  const initializedDialogRef = useRef(null);
  const stickToBottomRef = useRef(true);

  /**
   * Загружает предыдущую страницу истории.
   */
  const handleLoadOlder = useCallback(() => {
    const element = messagesListRef.current;
    const dialogId = selectedUser?.id;

    if (
      !element ||
      !dialogId ||
      initializedDialogRef.current !== dialogId ||
      scrollRestoreRef.current ||
      !hasMore ||
      isLoadingMore ||
      isLoadingMessages ||
      !loadMore
    ) {
      return;
    }

    scrollRestoreRef.current = {
      dialogId,
      scrollHeight: element.scrollHeight,
      scrollTop: element.scrollTop,
    };

    void loadMore();
  }, [selectedUser?.id, hasMore, isLoadingMore, isLoadingMessages, loadMore]);

  /**
   * Запоминает, находится ли пользователь внизу переписки.
   */
  const handleScroll = () => {
    const element = messagesListRef.current;
    if (!element) return;

    const distanceToBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight;

    stickToBottomRef.current = distanceToBottom < 80;
  };

  // Ошибочный запрос не должен блокировать повторную загрузку.
  useEffect(() => {
    if (messagesError) {
      scrollRestoreRef.current = null;
    }
  }, [messagesError]);

  useLayoutEffect(() => {
    const element = messagesListRef.current;
    const dialogId = selectedUser?.id;

    if (!element || !dialogId) return;

    if (currentDialogRef.current !== dialogId) {
      currentDialogRef.current = dialogId;
      initializedDialogRef.current = null;
      scrollRestoreRef.current = null;
      stickToBottomRef.current = true;
    }

    if (isLoadingMessages) return;

    const belongsToDialog = messages.every(
      (message) =>
        (message.senderId === currentUserId &&
          message.receiverId === dialogId) ||
        (message.senderId === dialogId && message.receiverId === currentUserId)
    );

    if (!belongsToDialog) return;

    const bottom = () =>
      Math.max(0, element.scrollHeight - element.clientHeight);

    // Первоначальное открытие переписки.
    if (initializedDialogRef.current !== dialogId) {
      if (messages.length === 0) return;

      element.scrollTop = bottom();
      initializedDialogRef.current = dialogId;
      return;
    }

    // Восстановление позиции после добавления старой истории.
    if (!isLoadingMore && scrollRestoreRef.current) {
      const snapshot = scrollRestoreRef.current;

      if (snapshot.dialogId === dialogId) {
        element.scrollTop =
          snapshot.scrollTop + element.scrollHeight - snapshot.scrollHeight;
      }

      scrollRestoreRef.current = null;
      return;
    }

    // Не мешаем читать историю при появлении новых сообщений.
    if (!isLoadingMore && stickToBottomRef.current) {
      element.scrollTop = bottom();
    }
  }, [
    messages,
    isLoadingMessages,
    isLoadingMore,
    selectedUser?.id,
    currentUserId,
  ]);

  // Отмечает сообщения прочитанными только в активной вкладке.
  useEffect(() => {
    if (
      messages.length === 0 ||
      !selectedUser?.id ||
      typeof markAsRead !== 'function'
    ) {
      return;
    }

    const markVisibleMessagesAsRead = () => {
      if (document.visibilityState === 'visible') {
        void markAsRead();
      }
    };

    // Проверяет видимость при открытии переписки и изменении сообщений.
    markVisibleMessagesAsRead();

    // Повторно проверяет видимость при возвращении на вкладку.
    document.addEventListener('visibilitychange', markVisibleMessagesAsRead);

    return () => {
      document.removeEventListener(
        'visibilitychange',
        markVisibleMessagesAsRead
      );
    };
  }, [messages, selectedUser?.id, markAsRead]);

  const { shareEntity } = useShareEntity({
    normalizeFn: normalizeSharedMessage,
    onSuccess: () => navigate('/messages'),
  });

  const loadMoreRef = useInfiniteScrollTrigger({
    hasMore:
      hasMore && !isLoadingMessages && messages.length > 0 && !messagesError,
    isLoadingMore,
    onLoadMore: handleLoadOlder,
    rootRef: messagesListRef,
    rootMargin: '80px 0px 0px 0px',
  });

  if (!selectedUser?.id) {
    return (
      <div className={styles.chat}>
        <div className={styles.chatHeader}>
          <IconButton
            icon="←"
            variant="ghost"
            size="md"
            onClick={onBack}
            ariaLabel="Назад к списку диалогов"
          />
        </div>

        <ContentState
          loading={isLoadingUser}
          error={userError}
          isEmpty
          emptyIcon="💬"
          emptyTitle="Собеседник не найден"
          emptyDescription="Вернитесь к списку диалогов"
        />
      </div>
    );
  }

  return (
    <div className={styles.chat}>
      <EntityHeader className={styles.chatHeader}>
        <div className={styles.chatHeaderInner}>
          <IconButton
            icon="←"
            variant="ghost"
            size="md"
            onClick={onBack}
            ariaLabel="Назад к списку диалогов"
          />

          <Link
            to={`/profile/${selectedUser.id}`}
            className={styles.userInfo}
            aria-label={`Открыть профиль ${selectedUser.name}`}
          >
            <EntityMeta
              avatar={selectedUser.avatarUrl}
              title={selectedUser.name}
              subtitle={partnerOnline ? 'В сети' : 'Не в сети'}
            />
          </Link>

          <IconButton
            icon="🗑️"
            variant="ghost"
            size="sm"
            onClick={handleOpenClearDialog}
            ariaLabel="Очистить чат"
          />
        </div>
      </EntityHeader>

      <ConfirmDialog
        isOpen={isClearDialogOpen}
        onClose={handleCloseClearDialog}
        onConfirm={handleConfirmClearChat}
        title="Очистить переписку?"
        description="История сообщений будет скрыта только у вас. У собеседника она останется."
        confirmText="Очистить"
        cancelText="Отмена"
        confirmVariant="danger"
        loading={isClearingChat}
      />

      {showSharedRetry && (
        <div
          className={styles.shareRetryPanel}
          role={isSharedPending ? 'status' : 'alert'}
        >
          <div className={styles.shareRetryContent}>
            <strong>
              {isRetryingShared
                ? 'Отправка материала'
                : isSharedPending
                  ? 'Поделиться материалом?'
                  : 'Не удалось переслать материал'}
            </strong>

            <p>
              {isSharedPending
                ? `Отправить выбранный материал пользователю ${selectedUser.name}?`
                : sharedSendError ||
                  'Материал сохранён. Можно повторить отправку или отменить её.'}
            </p>
          </div>

          <div className={styles.shareRetryActions}>
            <Button
              size="sm"
              loading={isRetryingShared}
              onClick={onRetryShared}
            >
              {isRetryingShared
                ? 'Отправляем...'
                : isSharedPending
                  ? 'Отправить'
                  : 'Повторить'}
            </Button>

            <Button
              size="sm"
              variant="secondary"
              disabled={isRetryingShared}
              onClick={onCancelShared}
            >
              Отменить пересылку
            </Button>
          </div>
        </div>
      )}

      <div
        ref={messagesListRef}
        className={styles.messagesList}
        onScroll={handleScroll}
        role="log"
        aria-label="История сообщений"
      >
        <div ref={loadMoreRef} className={styles.loadMoreTrigger} />

        {messages.length > 0 && (
          <InfiniteScrollFooter
            hasMore={hasMore}
            isLoading={isLoadingMore}
            error={messagesError}
            onRetry={handleLoadOlder}
            endMessage="Сообщений больше нет"
          />
        )}

        {messages.length === 0 ? (
          <ContentState
            loading={isLoadingMessages}
            error={messagesError}
            isEmpty
            emptyIcon="💬"
            emptyTitle="Пока нет сообщений"
            emptyDescription="Напишите первое сообщение"
            onRetry={onRetry}
          />
        ) : (
          messages.map((msg) => (
            <Message
              key={msg.id}
              message={msg}
              isOwn={msg.senderId === currentUserId}
              sharedEntity={msg.sharedEntity}
              onOpenOriginal={navigate}
              onPlayMedia={onPlayMedia}
              onShareEntity={shareEntity}
              toggleLike={onToggleLike}
              onUpdate={onUpdateMessage}
              onDelete={onDeleteMessage}
            />
          ))
        )}
      </div>
      <MessageForm partnerId={selectedUser?.id} onSubmit={onSendMessage} />
    </div>
  );
};
