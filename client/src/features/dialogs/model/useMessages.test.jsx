import { configureStore } from '@reduxjs/toolkit';
import { act, render, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';

import {
  publishChatCleared,
  publishMessageHidden,
  publishMessagesRead,
  publishMessageUpdated,
} from '../../../entities/dialog';
import { useInfiniteScroll } from '../../../shared/hooks';
import { publishRealtimeReady } from '../../../shared/lib';

import { useMessages } from './useMessages';

jest.mock('../../../shared/hooks', () => ({
  useInfiniteScroll: jest.fn(),
  useNormalizedData: jest.fn(({ items }) => items),
  useOptimisticLike: jest.fn(() => jest.fn()),
}));

const setItems = jest.fn();
const refetch = jest.fn().mockResolvedValue(undefined);

const messages = [
  { id: 1, senderId: 7, receiverId: 42, isRead: false },
  { id: 2, senderId: 42, receiverId: 7, isRead: false },
  { id: 3, senderId: 9, receiverId: 42, isRead: false },
];

const TestComponent = () => {
  useMessages({ partnerId: 7 });
  return null;
};

const renderUseMessages = () => {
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

  useInfiniteScroll.mockReturnValue({
    items: messages,
    setItems,
    refetch,
    isLoading: false,
    isLoadingMore: false,
    hasMore: false,
    error: null,
  });
});

test('обновляет входящее сообщение при прочтении в другой вкладке', () => {
  renderUseMessages();

  act(() => {
    publishMessagesRead({
      readerId: 42,
      messageIds: [1, 2, 3],
    });
  });

  expect(setItems).toHaveBeenCalledTimes(1);

  const updateItems = setItems.mock.calls[0][0];
  const result = updateItems(messages);

  expect(result.map((message) => message.isRead)).toEqual([true, false, false]);
});

test('обновляет исходящее сообщение после прочтения собеседником', () => {
  renderUseMessages();

  act(() => {
    publishMessagesRead({
      readerId: 7,
      messageIds: [1, 2, 3],
    });
  });

  expect(setItems).toHaveBeenCalledTimes(1);

  const updateItems = setItems.mock.calls[0][0];
  const result = updateItems(messages);

  expect(result.map((message) => message.isRead)).toEqual([false, true, false]);
});

test('обновляет нужное сообщение при message_updated', () => {
  renderUseMessages();

  act(() => {
    publishMessageUpdated({
      id: 1,
      senderId: 7,
      receiverId: 42,
      content: 'Изменённый текст',
      isEdited: true,
    });
  });

  expect(setItems).toHaveBeenCalledTimes(1);

  const updateItems = setItems.mock.calls[0][0];
  const result = updateItems(messages);

  expect(result).toEqual([
    {
      ...messages[0],
      content: 'Изменённый текст',
      isEdited: true,
    },
    messages[1],
    messages[2],
  ]);
});

test('не меняет состояние при message_updated из другого диалога', () => {
  renderUseMessages();

  act(() => {
    publishMessageUpdated({
      id: 3,
      senderId: 9,
      receiverId: 42,
      content: 'Чужой диалог',
      isEdited: true,
    });
  });

  expect(setItems).not.toHaveBeenCalled();
});

test('не добавляет отсутствующее сообщение при message_updated', () => {
  renderUseMessages();

  act(() => {
    publishMessageUpdated({
      id: 999,
      senderId: 7,
      receiverId: 42,
      content: 'Сообщение из незагруженной страницы',
      isEdited: true,
      createdAt: '2026-12-21T10:00:00.000Z',
      updatedAt: '2026-12-21T11:00:00.000Z',
    });
  });

  expect(setItems).toHaveBeenCalledTimes(1);

  const updateItems = setItems.mock.calls[0][0];

  // Проверяет, что исходный массив возвращается без изменений.
  expect(updateItems(messages)).toBe(messages);
});

test('удаляет сообщение из списка при message_hidden', () => {
  renderUseMessages();

  act(() => {
    publishMessageHidden({ messageId: 2 });
  });

  expect(setItems).toHaveBeenCalledTimes(1);

  const updateItems = setItems.mock.calls[0][0];
  const result = updateItems(messages);

  expect(result).toEqual([messages[0], messages[2]]);
});

test('очищает список и вызывает refetch при chat_cleared для открытого диалога', () => {
  renderUseMessages();

  act(() => {
    publishChatCleared({ partnerId: 7 });
  });

  expect(setItems).toHaveBeenCalledWith([]);
  expect(refetch).toHaveBeenCalledTimes(1);
});

test('не меняет состояние при chat_cleared для другого диалога', () => {
  renderUseMessages();

  act(() => {
    publishChatCleared({ partnerId: 99 });
  });

  expect(setItems).not.toHaveBeenCalled();
  expect(refetch).not.toHaveBeenCalled();
});

test('сверяет сообщения после авторизации WebSocket', () => {
  renderUseMessages();

  act(() => {
    publishRealtimeReady();
  });

  expect(refetch).toHaveBeenCalledTimes(1);
});

test('не дублирует сообщение при гонке HTTP и WebSocket', () => {
  const store = configureStore({
    reducer: {
      auth: (state = { user: { id: 42 } }) => state,
    },
  });

  const wrapper = ({ children }) => (
    <Provider store={store}>{children}</Provider>
  );

  const { result } = renderHook(() => useMessages({ partnerId: 7 }), {
    wrapper,
  });

  const optimistic = {
    id: 'temp-1',
    senderId: 42,
    receiverId: 7,
    content: 'Привет',
  };

  const realMessage = {
    ...optimistic,
    id: 100,
  };

  act(() => {
    result.current.replaceOptimistic('temp-1', realMessage);
  });

  const updateItems = setItems.mock.calls[0][0];

  // HTTP-ответ пришёл первым.
  expect(updateItems([optimistic])).toEqual([realMessage]);

  // WebSocket-событие пришло первым.
  expect(updateItems([optimistic, realMessage])).toEqual([realMessage]);
});
