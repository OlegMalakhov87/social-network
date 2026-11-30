import { configureStore } from '@reduxjs/toolkit';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';

import {
  publishMessagesRead,
  publishNewMessage,
} from '../../../entities/dialog';
import { useInfiniteScroll } from '../../../shared/hooks';
import { publishRealtimeReady } from '../../../shared/lib';

import { useDialogs } from './useDialogs';

jest.mock('../../../features/users', () => ({
  useOnline: jest.fn(() => new Map()),
}));

jest.mock('../../../shared/hooks', () => ({
  useInfiniteScroll: jest.fn(),
}));

const refetch = jest.fn().mockResolvedValue(undefined);

const TestComponent = () => {
  useDialogs({ searchQuery: '' });
  return null;
};

const renderUseDialogs = () => {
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
    items: [],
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
});
