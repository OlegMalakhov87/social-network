import { configureStore } from '@reduxjs/toolkit';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';

import {
  publishChatCleared,
  publishMessageHidden,
  publishMessageUpdated,
  publishMessagesRead,
  publishNewMessage,
} from '../../../entities/dialog';
import { useInfiniteScroll } from '../../../shared/hooks';
import { publishRealtimeReady } from '../../../shared/lib';

import { useOnline } from '../../../features/users';
import { useDialogs } from './useDialogs';

jest.mock('../../../features/users', () => ({
  useOnline: jest.fn(() => new Map()),
}));

jest.mock('../../../shared/hooks', () => ({
  useInfiniteScroll: jest.fn(),
}));

const setItems = jest.fn();

const refetch = jest.fn().mockResolvedValue(undefined);

let hookResult;

const TestComponent = () => {
  hookResult = useDialogs({ searchQuery: '' });
  return null;
};

/**
 * Создаёт тестовый диалог.
 *
 * @param {number} userId - Идентификатор собеседника
 * @param {number} messageId - Идентификатор последнего сообщения
 * @param {string} content - Содержимое сообщения
 * @returns {Object} Тестовый диалог
 */
const createDialog = (userId, messageId, content) => ({
  user: { id: userId },
  unreadCount: 0,
  lastMessage: {
    id: messageId,
    content,
    createdAt: '2026-12-21T10:00:00.000Z',
    isRead: false,
    isOwn: false,
  },
});

/**
 * Рендерит компонент с использованием useDialogs.
 *
 * @param {Object[]} items - Массив тестовых диалогов
 * @returns {Object} Результат рендера
 */
const renderUseDialogs = (items = []) => {
  useInfiniteScroll.mockReturnValue({
    items,
    setItems,
    isLoading: false,
    isLoadingMore: false,
    hasMore: false,
    error: null,
    loadMore: jest.fn(),
    refetch,
  });

  const store = configureStore({
    reducer: {
      auth: (state = { user: { id: 42 } }) => state,
    },
  });

  return render(
    <Provider store={store}>
      <TestComponent />
    </Provider>
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  hookResult = null;

  useOnline.mockReturnValue(new Map());

  useInfiniteScroll.mockReturnValue({
    items: [],
    setItems,
    isLoading: false,
    isLoadingMore: false,
    hasMore: false,
    error: null,
    loadMore: jest.fn(),
    refetch,
  });
});

describe('useDialogs', () => {
  test('обновляет диалоги при входящем сообщении', () => {
    renderUseDialogs();

    act(() => {
      publishNewMessage({
        id: 1,
        senderId: 10,
        receiverId: 42,
        content: 'Привет',
      });
    });

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test('игнорирует сообщения другого пользователя', () => {
    renderUseDialogs();

    act(() => {
      publishNewMessage({
        id: 2,
        senderId: 10,
        receiverId: 99,
        content: 'Другое сообщение',
      });
    });

    expect(refetch).not.toHaveBeenCalled();
  });

  test('отписывается при размонтировании', () => {
    const { unmount } = renderUseDialogs();

    unmount();

    act(() => {
      publishNewMessage({
        id: 3,
        senderId: 10,
        receiverId: 42,
        content: 'Новое сообщение',
      });
    });

    expect(refetch).not.toHaveBeenCalled();
  });

  test('обновляет список после прочтения в другой вкладке', () => {
    renderUseDialogs();

    act(() => {
      publishMessagesRead({
        readerId: 42,
        messageIds: [10, 11],
      });
    });

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test('не обновляет список при прочтении другим пользователем', () => {
    renderUseDialogs();

    act(() => {
      publishMessagesRead({
        readerId: 7,
        messageIds: [10],
      });
    });

    expect(refetch).not.toHaveBeenCalled();
  });

  test('сверяет диалоги после авторизации WebSocket', () => {
    renderUseDialogs();

    act(() => {
      publishRealtimeReady();
    });

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test('обновляет диалоги при исходящем сообщении из другой вкладки', () => {
    renderUseDialogs();

    act(() => {
      publishNewMessage({
        id: 15,
        senderId: 42,
        receiverId: 7,
        content: 'Привет',
      });
    });

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test('обновляет превью последнего сообщения после message_updated', () => {
    const dialogs = [
      createDialog(7, 15, 'Старый текст'),
      createDialog(8, 20, 'Другое сообщение'),
    ];

    renderUseDialogs(dialogs);

    const updatedMessage = {
      id: 15,
      content: 'Обновлённый текст',
      isEdited: true,
      updatedAt: '2026-12-21T11:00:00.000Z',
    };

    act(() => {
      publishMessageUpdated(updatedMessage);
    });

    expect(setItems).toHaveBeenCalledTimes(1);

    const updateItems = setItems.mock.calls[0][0];
    const result = updateItems(dialogs);

    expect(result[0].lastMessage.content).toBe('Обновлённый текст');
    expect(result[0].lastMessage).not.toHaveProperty('isEdited');
    expect(result[0].lastMessage).not.toHaveProperty('updatedAt');

    // Другой диалог не изменяется.
    expect(result[1]).toBe(dialogs[1]);

    expect(refetch).not.toHaveBeenCalled();
  });

  test('преобразует общую сущность в подпись «Поделился»', () => {
    const sharedContent = JSON.stringify({
      type: 'post',
      id: 123,
    });

    renderUseDialogs([createDialog(7, 15, sharedContent)]);

    expect(hookResult.dialogs[0].lastMessage.content).toBe('Поделился');
  });

  test('обновляет список диалогов после message_hidden', () => {
    renderUseDialogs();

    act(() => {
      publishMessageHidden({ messageId: 15 });
    });

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test('обновляет список диалогов после chat_cleared', () => {
    renderUseDialogs();

    act(() => {
      publishChatCleared({ partnerId: 7 });
    });

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test('отписывается от новых событий при размонтировании', () => {
    const { unmount } = renderUseDialogs();

    unmount();

    act(() => {
      publishMessageUpdated({
        id: 15,
        content: 'Обновлённый текст',
        isEdited: true,
      });

      publishMessageHidden({ messageId: 15 });

      publishChatCleared({ partnerId: 7 });
    });

    expect(setItems).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
  });
});
