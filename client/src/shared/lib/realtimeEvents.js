const listeners = new Set();

/**
 * Подписывает обработчик на успешную авторизацию WebSocket.
 *
 * @param {Function} listener - Обработчик готовности соединения
 * @returns {Function} Функция отписки от события.
 */
export const subscribeRealtimeReady = (listener) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/**
 * Уведомляет подписчиков о готовности авторизованного WebSocket.
 *
 * Вызывается после подтверждения авторизации сервером.
 * Подписчики могут использовать событие для сверки данных через HTTP.
 *
 * @returns {void}
 */
export const publishRealtimeReady = () => {
  for (const listener of listeners) {
    try {
      listener();
    } catch (error) {
      console.error('Ошибка обработчика готовности WebSocket:', error);
    }
  }
};
