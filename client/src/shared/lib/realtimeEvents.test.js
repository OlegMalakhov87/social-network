import { publishRealtimeReady, subscribeRealtimeReady } from './realtimeEvents';

describe('realtimeEvents', () => {
  test('уведомляет всех подписчиков', () => {
    const first = jest.fn();
    const second = jest.fn();

    const unsubscribeFirst = subscribeRealtimeReady(first);
    const unsubscribeSecond = subscribeRealtimeReady(second);

    try {
      publishRealtimeReady();

      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribeFirst();
      unsubscribeSecond();
    }
  });

  test('не вызывает обработчик после отписки', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeRealtimeReady(listener);

    unsubscribe();
    publishRealtimeReady();

    expect(listener).not.toHaveBeenCalled();
  });

  test('ошибка одного подписчика не мешает остальным', () => {
    const logger = jest.spyOn(console, 'error').mockImplementation(() => {});

    const failing = jest.fn(() => {
      throw new Error('Ошибка подписчика');
    });

    const healthy = jest.fn();

    const unsubscribeFailing = subscribeRealtimeReady(failing);
    const unsubscribeHealthy = subscribeRealtimeReady(healthy);

    try {
      publishRealtimeReady();

      expect(healthy).toHaveBeenCalledTimes(1);
      expect(logger).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribeFailing();
      unsubscribeHealthy();
      logger.mockRestore();
    }
  });
});
