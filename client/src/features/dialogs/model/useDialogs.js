import { useEffect, useMemo } from 'react';
import { useSelector } from 'react-redux';

import { selectUser } from '../../../entities/auth';
import {
  fetchDialogsApi,
  normalizeDialogs,
  subscribeChatCleared,
  subscribeMessageHidden,
  subscribeMessagesRead,
  subscribeMessageUpdated,
  subscribeNewMessage,
} from '../../../entities/dialog';
import { useOnline } from '../../../features/users';
import { useInfiniteScroll } from '../../../shared/hooks';
import { apiFetchItems, subscribeRealtimeReady } from '../../../shared/lib';
import { parseSharedEntity } from '../../../shared/utils';

/**
 * Возвращает список диалогов и дополняет его статусами собеседников.
 *
 * @param {Object} params - Параметры запроса
 * @param {string} [params.searchQuery=''] - Поисковый запрос
 * @returns {{
 *   dialogs: Array<Object>,
 *   currentUserId: number|undefined,
 *   isLoading: boolean,
 *   isLoadingMore: boolean,
 *   hasMore: boolean,
 *   error: { message: string, fieldErrors?: Object }|null,
 *   loadMore: Function,
 *   refetch: Function
 * }} Диалоги и состояние загрузки
 */
export function useDialogs({ searchQuery = '' }) {
  const currentUser = useSelector(selectUser);
  const currentUserId = currentUser?.id;

  const scrollDeps = useMemo(
    () => [currentUserId, searchQuery],
    [currentUserId, searchQuery]
  );

  const {
    items: dialogsItems,
    setItems: setDialogsItems,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMore,
    refetch,
  } = useInfiniteScroll({
    /**
     * Загружает страницу диалогов.
     *
     * @param {Object} query - Параметры страницы
     * @param {number} query.page - Номер страницы
     * @param {number} query.limit - Размер страницы
     * @param {AbortSignal} query.signal - Сигнал отмены
     * @returns {Promise<{items: Array, hasMore: boolean}>|{items: Array, hasMore: boolean}} Страница диалогов
     */
    fetchFn: ({ page, limit, signal }) => {
      if (!currentUserId || currentUserId <= 0) {
        return { items: [], hasMore: false };
      }
      return apiFetchItems(fetchDialogsApi, {
        params: { q: searchQuery, page, limit },
        signal,
      });
    },
    deps: scrollDeps,
  });

  // Обновляет список диалогов после нового сообщения любого из участников.
  useEffect(() => {
    if (!currentUserId) return;

    return subscribeNewMessage((message) => {
      const isParticipant =
        message.senderId === currentUserId ||
        message.receiverId === currentUserId;

      if (!isParticipant) return;

      void refetch();
    });
  }, [currentUserId, refetch]);

  // Обновляет счетчик непрочитанных сообщений в списке диалогов после получения входящего сообщения.
  useEffect(() => {
    if (!currentUserId) return;

    return subscribeMessagesRead((receipt) => {
      if (
        receipt?.readerId !== currentUserId ||
        !Array.isArray(receipt.messageIds) ||
        receipt.messageIds.length === 0
      ) {
        return;
      }

      void refetch();
    });
  }, [currentUserId, refetch]);

  // Обновляет превью последнего сообщения после его изменения.
  useEffect(() => {
    if (!currentUserId) return;

    return subscribeMessageUpdated((message) => {
      setDialogsItems((prev) => {
        const dialogIndex = prev.findIndex(
          (dialog) => dialog.lastMessage?.id === message.id
        );

        if (dialogIndex === -1) return prev;

        const next = [...prev];
        const dialog = prev[dialogIndex];

        next[dialogIndex] = {
          ...dialog,
          lastMessage: {
            ...dialog.lastMessage,
            content: message.content,
          },
        };

        return next;
      });
    });
  }, [currentUserId, setDialogsItems]);

  // Обновляет список диалогов после скрытия сообщения.
  useEffect(() => {
    if (!currentUserId) return;

    return subscribeMessageHidden(() => {
      void refetch();
    });
  }, [currentUserId, refetch]);

  // Обновляет список диалогов после очистки переписки.
  useEffect(() => {
    if (!currentUserId) return;

    return subscribeChatCleared(() => {
      void refetch();
    });
  }, [currentUserId, refetch]);

  // Восстанавливает актуальные диалоги после авторизации WebSocket.
  useEffect(() => {
    if (!currentUserId) return;

    return subscribeRealtimeReady(() => {
      void refetch();
    });
  }, [currentUserId, refetch]);

  const interlocutorIds = useMemo(
    () => [...new Set(dialogsItems.map((d) => d.user.id).filter(Boolean))],
    [dialogsItems]
  );

  const onlineMap = useOnline(interlocutorIds);

  const enrichedData = useMemo(
    () =>
      dialogsItems.map((dialog) => ({
        ...dialog,
        lastMessage: dialog.lastMessage
          ? {
              ...dialog.lastMessage,
              // Заменяет общую сущность короткой подписью.
              content: parseSharedEntity(dialog.lastMessage.content)
                ? 'Поделился'
                : dialog.lastMessage.content,
            }
          : null,
        user: {
          ...dialog.user,
          online: onlineMap.get(dialog.user.id) ?? false,
        },
      })),
    [dialogsItems, onlineMap]
  );

  const normalizedDialogs = useMemo(
    () => enrichedData.map(normalizeDialogs),
    [enrichedData]
  );

  return {
    dialogs: normalizedDialogs,
    currentUserId,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMore,
    refetch,
  };
}
