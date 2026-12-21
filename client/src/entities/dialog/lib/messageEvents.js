const listeners = new Set();
const readListeners = new Set();
const updatedListeners = new Set();
const hiddenListeners = new Set();
const clearedListeners = new Set();

/**
 * Подписывает обработчик на новое сообщение.
 *
 * @param {Function} listener - Обработчик нового сообщения
 * @returns {Function} Обработчик отписки
 */
export const subscribeNewMessage = (listener) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/**
 * Передаёт новое сообщение подписчикам.
 *
 * @param {Object} message - Сообщение
 * @returns {void}
 */
export const publishNewMessage = (message) => {
  for (const listener of listeners) {
    try {
      listener(message);
    } catch (error) {
      console.error('Ошибка обработчика нового сообщения:', error);
    }
  }
};

/**
 * Подписывает обработчик на подтверждение прочтения.
 *
 * @param {Function} listener - Обработчик прочтения
 * @returns {Function} Обработчик отписки
 */
export const subscribeMessagesRead = (listener) => {
  readListeners.add(listener);

  return () => {
    readListeners.delete(listener);
  };
};

/**
 * Передаёт подтверждение прочтения подписчикам.
 *
 * @param {Object} receipt - Данные прочтения
 * @returns {void}
 */
export const publishMessagesRead = (receipt) => {
  for (const listener of readListeners) {
    try {
      listener(receipt);
    } catch (error) {
      console.error('Ошибка обработчика подтверждения прочтения:', error);
    }
  }
};

/**
 * Подписывает обработчик на изменение сообщения.
 *
 * @param {Function} listener - Обработчик изменения
 * @returns {Function} Обработчик отписки
 */
export const subscribeMessageUpdated = (listener) => {
  updatedListeners.add(listener);

  return () => {
    updatedListeners.delete(listener);
  };
};

/**
 * Передаёт изменение сообщения подписчикам.
 *
 * @param {Object} message - Изменённые данные сообщения
 * @returns {void}
 */
export const publishMessageUpdated = (message) => {
  for (const listener of updatedListeners) {
    try {
      listener(message);
    } catch (error) {
      console.error('Ошибка обработчика изменения сообщения:', error);
    }
  }
};

/**
 * Подписывает обработчик на скрытие сообщения.
 *
 * @param {Function} listener - Обработчик скрытия
 * @returns {Function} Обработчик отписки
 */
export const subscribeMessageHidden = (listener) => {
  hiddenListeners.add(listener);

  return () => {
    hiddenListeners.delete(listener);
  };
};

/**
 * Передаёт скрытие сообщения подписчикам.
 *
 * @param {Object} data - Данные скрытия
 * @returns {void}
 */
export const publishMessageHidden = (data) => {
  for (const listener of hiddenListeners) {
    try {
      listener(data);
    } catch (error) {
      console.error('Ошибка обработчика скрытия сообщения:', error);
    }
  }
};

/**
 * Подписывает обработчик на очистку переписки.
 *
 * @param {Function} listener - Обработчик очистки
 * @returns {Function} Обработчик отписки
 */
export const subscribeChatCleared = (listener) => {
  clearedListeners.add(listener);

  return () => {
    clearedListeners.delete(listener);
  };
};

/**
 * Передаёт очистку переписки подписчикам.
 *
 * @param {Object} data - Данные очищенной переписки
 * @returns {void}
 */
export const publishChatCleared = (data) => {
  for (const listener of clearedListeners) {
    try {
      listener(data);
    } catch (error) {
      console.error('Ошибка обработчика очистки переписки:', error);
    }
  }
};
