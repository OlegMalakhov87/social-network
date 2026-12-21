import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSelector } from 'react-redux';

import { selectUser } from '../../../entities/auth';
import {
  fetchMessagesApi,
  markMessagesAsRead,
  normalizeMessages,
  subscribeChatCleared,
  subscribeMessageHidden,
  subscribeMessageUpdated,
  subscribeMessagesRead,
  subscribeNewMessage,
} from '../../../entities/dialog';
import { addLikeApi, deleteLikeApi } from '../../../entities/like';
import {
  useInfiniteScroll,
  useNormalizedData,
  useOptimisticLike,
} from '../../../shared/hooks';
import { apiFetchItems, subscribeRealtimeReady } from '../../../shared/lib';

/**
 * Возвращает сообщения выбранного диалога и обновляет их локально.
 *
 * @param {Object} params - Параметры запроса
 * @param {number|null} [params.partnerId=null] - Идентификатор собеседника
 * @returns {{
 *   messages: Array<Object>,
 *   isLoading: boolean,
 *   isLoadingMore: boolean,
 *   hasMore: boolean,
 *   error: { message: string, fieldErrors?: Object }|null,
 *   loadMore: Function,
 *   refetch: Function,
 *   addOptimistic: Function,
 *   replaceOptimistic: Function,
 *   removeOptimistic: Function,
 *   updateMessageInState: Function,
 *   markAsRead: Function,
 *   toggleLike: Function
 * }} Сообщения диалога и действия
 */
export function useMessages({ partnerId = null }) {
  const currentUser = useSelector(selectUser);
  const currentUserId = currentUser?.id;

  // Запоминает уже отправленные отметки прочтения.
  const readIdsRef = useRef(new Set());

  const scrollDeps = useMemo(
    () => [currentUserId, partnerId],
    [currentUserId, partnerId]
  );

  const {
    items: messagesItems,
    setItems: setMessagesItems,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMore,
    refetch,
  } = useInfiniteScroll({
    /**
     * Загружает страницу сообщений.
     *
     * @param {Object} query - Параметры страницы
     * @param {number} query.page - Номер страницы
     * @param {number} query.limit - Размер страницы
     * @param {AbortSignal} query.signal - Сигнал отмены
     * @returns {Promise<{items: Array, hasMore: boolean}>|{items: Array, hasMore: boolean}} Страница сообщений
     */
    fetchFn: ({ page, limit, signal }) => {
      if (!currentUserId || !partnerId) {
        return { items: [], hasMore: false };
      }
      return apiFetchItems(fetchMessagesApi, {
        params: { partnerId, page, limit },
        signal,
      });
    },
    deps: scrollDeps,
  });

  // Подписывается на новые сообщения. Соединение WebSocket держит приложение.
  useEffect(() => {
    if (!currentUserId || !partnerId) {
      return;
    }

    return subscribeNewMessage((msg) => {
      const belongsToCurrentDialog =
        (msg.senderId === partnerId && msg.receiverId === currentUserId) ||
        (msg.receiverId === partnerId && msg.senderId === currentUserId);

      if (!belongsToCurrentDialog) return;

      setMessagesItems((prev) => {
        if (prev.some((message) => message.id === msg.id)) {
          return prev;
        }

        return [msg, ...prev];
      });
    });
  }, [currentUserId, partnerId, setMessagesItems]);

  // Подписывается на новые непрочитанные сообщения, синхронизирует их состояние для разных вкладок.
  // Соединение WebSocket держит приложение.
  useEffect(() => {
    if (!currentUserId || !partnerId) return;

    return subscribeMessagesRead((receipt) => {
      if (
        !Array.isArray(receipt?.messageIds) ||
        receipt.messageIds.length === 0
      ) {
        return;
      }

      const readByPartner = receipt.readerId === partnerId;
      const readByMe = receipt.readerId === currentUserId;

      if (!readByPartner && !readByMe) return;

      const readIds = new Set(receipt.messageIds);

      setMessagesItems((prev) =>
        prev.map((message) => {
          const isOutgoing =
            message.senderId === currentUserId &&
            message.receiverId === partnerId;

          const isIncoming =
            message.senderId === partnerId &&
            message.receiverId === currentUserId;

          const shouldMarkAsRead =
            readIds.has(message.id) &&
            !message.isRead &&
            ((readByPartner && isOutgoing) || (readByMe && isIncoming));

          return shouldMarkAsRead ? { ...message, isRead: true } : message;
        })
      );
    });
  }, [currentUserId, partnerId, setMessagesItems]);

  // Обновляет сообщение после изменения в другой вкладке.
  useEffect(() => {
    if (!currentUserId || !partnerId) return;

    return subscribeMessageUpdated((updatedMessage) => {
      const belongsToCurrentDialog =
        (updatedMessage.senderId === partnerId &&
          updatedMessage.receiverId === currentUserId) ||
        (updatedMessage.receiverId === partnerId &&
          updatedMessage.senderId === currentUserId);

      if (!belongsToCurrentDialog) return;

      setMessagesItems((prev) => {
        const messageExists = prev.some(
          (message) => message.id === updatedMessage.id
        );

        if (!messageExists) return prev;

        return prev.map((message) =>
          message.id === updatedMessage.id
            ? { ...message, ...updatedMessage }
            : message
        );
      });
    });
  }, [currentUserId, partnerId, setMessagesItems]);

  // Удаляет скрытое сообщение из локального списка текущего пользователя.
  useEffect(() => {
    if (!currentUserId || !partnerId) return;

    return subscribeMessageHidden(({ messageId }) => {
      if (!Number.isSafeInteger(messageId)) return;

      setMessagesItems((prev) => {
        if (!prev.some((message) => message.id === messageId)) {
          return prev;
        }

        return prev.filter((message) => message.id !== messageId);
      });

      readIdsRef.current.delete(messageId);
    });
  }, [currentUserId, partnerId, setMessagesItems]);

  // Очищает открытую переписку после очистки в другой вкладке.
  useEffect(() => {
    if (!currentUserId || !partnerId) return;

    return subscribeChatCleared(({ partnerId: clearedPartnerId }) => {
      if (clearedPartnerId !== partnerId) return;

      readIdsRef.current.clear();
      setMessagesItems([]);

      // Перезагружает первую страницу и сбрасывает пагинацию.
      void refetch();
    });
  }, [currentUserId, partnerId, refetch, setMessagesItems]);

  // Восстанавливает сообщения, пропущенные во время разрыва соединения.
  useEffect(() => {
    if (!currentUserId || !partnerId) return;

    return subscribeRealtimeReady(() => {
      void refetch();
    });
  }, [currentUserId, partnerId, refetch]);

  /**
   * Добавляет сообщение в список до ответа сервера.
   *
   * @param {Object} msg - Сообщение
   * @returns {void}
   */
  const addOptimistic = useCallback(
    (msg) => {
      setMessagesItems((prev) => [msg, ...prev]);
    },
    [setMessagesItems]
  );

  /**
   * Заменяет временное сообщение результатом отправки.
   *
   * Не создаёт дубликат, если реальное сообщение уже поступило
   * через WebSocket до получения HTTP-ответа.
   *
   * @param {string|number} tempId - Идентификатор временного сообщения
   * @param {Object|null} realMsg - Сообщение сервера или null при ошибке
   * @returns {void}
   */
  const replaceOptimistic = useCallback(
    (tempId, realMsg) => {
      setMessagesItems((prev) => {
        if (realMsg === null) {
          return prev.filter((message) => message.id !== tempId);
        }

        const alreadyReceived = prev.some(
          (message) => message.id === realMsg.id
        );

        if (alreadyReceived) {
          // Удаляет временную копию, сохраняя уже полученное сообщение.
          return prev.filter((message) => message.id !== tempId);
        }

        return prev.map((message) =>
          message.id === tempId ? { ...message, ...realMsg } : message
        );
      });
    },
    [setMessagesItems]
  );

  /**
   * Удаляет сообщение из списка до ответа сервера.
   *
   * @param {number|string} messageId - Идентификатор сообщения
   * @returns {void}
   */
  const removeOptimistic = useCallback(
    (messageId) => {
      setMessagesItems((prev) => prev.filter((m) => m.id !== messageId));
    },
    [setMessagesItems]
  );

  const markAsRead = useCallback(async () => {
    const unreadIds = messagesItems
      .filter(
        (m) =>
          m.senderId === partnerId &&
          m.receiverId === currentUserId &&
          !m.isRead &&
          !readIdsRef.current.has(m.id)
      )
      .map((m) => m.id);

    if (unreadIds.length === 0) return false;

    unreadIds.forEach((id) => readIdsRef.current.add(id));

    try {
      await markMessagesAsRead(unreadIds);
      setMessagesItems((prev) =>
        prev.map((m) => (unreadIds.includes(m.id) ? { ...m, isRead: true } : m))
      );
      return true;
    } catch (err) {
      // Откатывает отметку, если сервер не подтвердил прочтение.
      unreadIds.forEach((id) => readIdsRef.current.delete(id));
      console.error('Ошибка отметки прочтения:', err);
      return false;
    }
  }, [messagesItems, setMessagesItems, partnerId, currentUserId]);

  /**
   * Обновляет отдельные поля сообщения.
   *
   * @param {number|string} messageId - Идентификатор сообщения
   * @param {Object} updates - Поля для обновления
   * @returns {void}
   */
  const updateMessageInState = useCallback(
    (messageId, updates) => {
      setMessagesItems((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, ...updates } : m))
      );
    },
    [setMessagesItems]
  );

  const toggleLike = useOptimisticLike({
    setItems: setMessagesItems,
    addLikeFn: addLikeApi,
    deleteLikeFn: deleteLikeApi,
    currentUserId: currentUserId,
    targetType: 'messages',
  });

  const chronologicalMessages = useMemo(
    () => [...messagesItems].reverse(),
    [messagesItems]
  );

  const normalizedMessages = useNormalizedData({
    items: chronologicalMessages,
    normalizeFn: normalizeMessages,
  });

  return {
    messages: normalizedMessages,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMore,
    refetch,
    replaceOptimistic,
    updateMessageInState,
    markAsRead,
    addOptimistic,
    removeOptimistic,
    toggleLike,
  };
}
