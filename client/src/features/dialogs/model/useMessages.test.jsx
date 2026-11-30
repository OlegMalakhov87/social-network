import { configureStore } from '@reduxjs/toolkit';
import { act, render, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';

import { publishMessagesRead } from '../../../entities/dialog';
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
