import { act, cleanup, render } from '@testing-library/react';
import { useDispatch, useSelector } from 'react-redux';
import {
  handleWebSocketSessionRevoked,
  refreshWebSocketAccess,
} from '../../entities/auth';
import {
  publishMessageUpdated,
  publishNewMessage,
} from '../../entities/dialog';
import { publishRealtimeReady } from '../../shared/lib';
import { AppWebSocket } from './AppWebSocket';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn(),
  useSelector: jest.fn(),
}));

jest.mock('../../entities/auth', () => ({
  selectToken: (state) => state.auth.token,
  refreshWebSocketAccess: jest.fn(() => ({ type: 'test/wsRefresh' })),
  handleWebSocketSessionRevoked: jest.fn((token) => ({
    type: 'test/wsRevoked',
    payload: token,
  })),
}));

jest.mock('../../entities/dialog', () => ({
  publishMessagesRead: jest.fn(),
  publishNewMessage: jest.fn(),
  publishMessageUpdated: jest.fn(),
  publishMessageHidden: jest.fn(),
  publishChatCleared: jest.fn(),
}));

jest.mock('../../shared/config', () => ({
  WS_URL: 'ws://localhost:5000',
}));

jest.mock('../../shared/lib', () => ({
  publishRealtimeReady: jest.fn(),
}));

class MockWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.send = jest.fn();
    this.close = jest.fn(() => {
      this.onclose?.({ code: 1000 });
    });
    MockWebSocket.instances.push(this);
  }

  emitOpen() {
    this.onopen?.();
  }

  emitMessage(message) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  emitClose(code) {
    this.onclose?.({ code });
  }
}

describe('AppWebSocket', () => {
  const OriginalWebSocket = global.WebSocket;
  let token;
  let dispatch;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();

    MockWebSocket.instances = [];
    global.WebSocket = MockWebSocket;

    token = 'access-A';
    dispatch = jest.fn(() => Promise.resolve());

    useDispatch.mockReturnValue(dispatch);

    useSelector.mockImplementation((selector) => selector({ auth: { token } }));

    // Восстанавливает реализации моков перед каждым тестом.
    refreshWebSocketAccess.mockImplementation(() => ({
      type: 'test/wsRefresh',
    }));

    handleWebSocketSessionRevoked.mockImplementation((token) => ({
      type: 'test/wsRevoked',
      payload: token,
    }));
  });

  afterEach(() => {
    cleanup();
    jest.clearAllTimers();
    jest.useRealTimers();
    global.WebSocket = OriginalWebSocket;
  });

  test('не подключается, если access JWT отсутствует', () => {
    token = null;

    render(<AppWebSocket />);

    expect(MockWebSocket.instances).toHaveLength(0);
  });

  test('создаёт WebSocket без JWT в URL и отправляет JWT первым сообщением', () => {
    render(<AppWebSocket />);
    const ws = MockWebSocket.instances[0];

    expect(MockWebSocket.instances).toHaveLength(1);
    expect(ws.url).toBe('ws://localhost:5000');
    expect(ws.url).not.toContain('token=');

    act(() => ws.emitOpen());

    expect(ws.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'auth', token: 'access-A' })
    );
  });

  test('публикует new_message через общий канал событий', () => {
    render(<AppWebSocket />);
    const ws = MockWebSocket.instances[0];
    const message = { id: 15, senderId: 1, receiverId: 2 };

    act(() => ws.emitMessage({ type: 'new_message', data: message }));

    expect(publishNewMessage).toHaveBeenCalledTimes(1);
    expect(publishNewMessage).toHaveBeenCalledWith(message);
  });

  test('публикует message_updated с корректными данными', () => {
    render(<AppWebSocket />);

    const ws = MockWebSocket.instances[0];

    const message = {
      id: 15,
      senderId: 1,
      receiverId: 2,
      content: 'Обновлённый текст',
      isEdited: true,
      createdAt: '2026-12-21T10:00:00.000Z',
      updatedAt: '2026-12-21T11:00:00.000Z',
    };

    act(() => {
      ws.emitMessage({
        type: 'message_updated',
        data: message,
      });
    });

    expect(publishMessageUpdated).toHaveBeenCalledTimes(1);
    expect(publishMessageUpdated).toHaveBeenCalledWith(message);
  });

  test('игнорирует message_updated без updatedAt', () => {
    render(<AppWebSocket />);

    const ws = MockWebSocket.instances[0];

    const message = {
      id: 15,
      senderId: 1,
      receiverId: 2,
      content: 'Обновлённый текст',
      isEdited: true,
      createdAt: '2026-12-21T10:00:00.000Z',
    };

    act(() => {
      ws.emitMessage({
        type: 'message_updated',
        data: message,
      });
    });

    expect(publishMessageUpdated).not.toHaveBeenCalled();
  });

  test('при смене JWT закрывает старое соединение и создаёт новое', () => {
    const { rerender } = render(<AppWebSocket />);
    const oldSocket = MockWebSocket.instances[0];

    token = 'access-B';
    rerender(<AppWebSocket />);

    expect(oldSocket.close).toHaveBeenCalledTimes(1);
    expect(MockWebSocket.instances).toHaveLength(2);

    const newSocket = MockWebSocket.instances[1];
    act(() => newSocket.emitOpen());

    expect(newSocket.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'auth', token: 'access-B' })
    );
  });

  test('при закрытии 4002 запрашивает refresh через Redux thunk', () => {
    render(<AppWebSocket />);

    act(() => MockWebSocket.instances[0].emitClose(4002));

    expect(refreshWebSocketAccess).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: 'test/wsRefresh' });
  });

  test('при закрытии 4003 обрабатывает отзыв текущей сессии', () => {
    render(<AppWebSocket />);

    act(() => MockWebSocket.instances[0].emitClose(4003));

    expect(handleWebSocketSessionRevoked).toHaveBeenCalledWith('access-A');
    expect(dispatch).toHaveBeenCalledWith({
      type: 'test/wsRevoked',
      payload: 'access-A',
    });
  });

  test('при временном сбое переподключается с задержкой', () => {
    render(<AppWebSocket />);

    act(() => {
      MockWebSocket.instances[0].emitClose(1006);
      jest.advanceTimersByTime(4000);
    });

    expect(MockWebSocket.instances).toHaveLength(2);
  });

  test('после размонтирования не переподключается', () => {
    const { unmount } = render(<AppWebSocket />);
    const ws = MockWebSocket.instances[0];

    unmount();

    expect(ws.close).toHaveBeenCalledTimes(1);

    act(() => {
      ws.emitClose(1006);
      jest.advanceTimersByTime(30000);
    });

    expect(MockWebSocket.instances).toHaveLength(1);
  });

  test('публикует готовность только после authSuccess', () => {
    render(<AppWebSocket />);

    const ws = MockWebSocket.instances[0];

    act(() => ws.emitOpen());

    expect(publishRealtimeReady).not.toHaveBeenCalled();

    act(() => {
      ws.emitMessage({ type: 'authSuccess' });
    });

    expect(publishRealtimeReady).toHaveBeenCalledTimes(1);
  });

  test('повторно публикует готовность после переподключения', () => {
    render(<AppWebSocket />);

    const firstSocket = MockWebSocket.instances[0];

    act(() => {
      firstSocket.emitMessage({ type: 'authSuccess' });
    });

    act(() => {
      firstSocket.emitClose(1006);
      jest.advanceTimersByTime(4000);
    });

    expect(MockWebSocket.instances).toHaveLength(2);

    const secondSocket = MockWebSocket.instances[1];

    act(() => {
      secondSocket.emitMessage({ type: 'authSuccess' });
    });

    expect(publishRealtimeReady).toHaveBeenCalledTimes(2);
  });

  test('продолжает переподключаться после пяти неудачных попыток', () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);

    try {
      render(<AppWebSocket />);

      for (let i = 0; i < 7; i++) {
        const ws = MockWebSocket.instances.at(-1);

        act(() => {
          ws.emitClose(1006);
          jest.advanceTimersByTime(10000);
        });
      }

      expect(MockWebSocket.instances).toHaveLength(8);
    } finally {
      randomSpy.mockRestore();
    }
  });

  test('сбрасывает задержку после успешной авторизации', () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);

    try {
      render(<AppWebSocket />);

      for (let i = 0; i < 4; i++) {
        const ws = MockWebSocket.instances.at(-1);

        act(() => {
          ws.emitClose(1006);
          jest.advanceTimersByTime(10000);
        });
      }

      const ws = MockWebSocket.instances.at(-1);

      act(() => {
        ws.emitMessage({ type: 'authSuccess' });
        ws.emitClose(1006);
      });

      act(() => {
        jest.advanceTimersByTime(1999);
      });

      expect(MockWebSocket.instances).toHaveLength(5);

      act(() => {
        jest.advanceTimersByTime(1);
      });

      expect(MockWebSocket.instances).toHaveLength(6);
    } finally {
      randomSpy.mockRestore();
    }
  });

  test.each([4001, 4004])(
    'не переподключается автоматически при коде %i',
    (code) => {
      render(<AppWebSocket />);

      act(() => {
        MockWebSocket.instances[0].emitClose(code);
        jest.advanceTimersByTime(60000);
      });

      expect(MockWebSocket.instances).toHaveLength(1);
    }
  );
});
