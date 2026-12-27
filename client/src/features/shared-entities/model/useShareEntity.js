import { useCallback } from 'react';

const SHARED_ENTITY_STATUSES = new Set(['pending', 'sending', 'failed']);

const SHARE_ENTITY_RUNTIME_ID = `${Date.now()}-${Math.random()
  .toString(36)
  .slice(2)}`;

/**
 * Сохраняет сущность для отправки и читает её из sessionStorage.
 *
 * @param {Object} params - Параметры сохранения
 * @param {Function} [params.normalizeFn] - Нормализует сущность перед сохранением
 * @param {string} [params.storageKey='sharedEntity'] - Ключ sessionStorage
 * @param {Function} [params.onSuccess] - Обработчик успешного сохранения
 * @returns {Object} Действия с сохранённой сущностью
 */
export const useShareEntity = ({
  normalizeFn,
  storageKey = 'sharedEntity',
  onSuccess,
}) => {
  const statusStorageKey = `${storageKey}:status`;
  const requestIdStorageKey = `${storageKey}:requestId`;
  const receiverStorageKey = `${storageKey}:receiverId`;

  /**
   * Сохраняет сущность и создаёт идентификатор запроса.
   *
   * @param {Object} entity - Сущность для отправки
   * @returns {void}
   */
  const shareEntity = useCallback(
    (entity) => {
      if (!entity) return;

      const normalized = normalizeFn ? normalizeFn(entity) : entity;
      const requestId = crypto.randomUUID();
      sessionStorage.removeItem(receiverStorageKey);

      sessionStorage.setItem(storageKey, JSON.stringify(normalized));
      sessionStorage.setItem(requestIdStorageKey, requestId);
      sessionStorage.setItem(
        statusStorageKey,
        JSON.stringify({ status: 'pending' })
      );

      onSuccess?.(normalized);
    },
    [
      normalizeFn,
      storageKey,
      statusStorageKey,
      requestIdStorageKey,
      receiverStorageKey,
      onSuccess,
    ]
  );

  /**
   * Возвращает сохранённую сущность.
   *
   * @returns {string|null} Сериализованная сущность
   */
  const getSharedEntity = useCallback(() => {
    return sessionStorage.getItem(storageKey);
  }, [storageKey]);

  /**
   * Возвращает идентификатор запроса.
   *
   * Создаёт идентификатор для ранее сохранённой сущности,
   * если он ещё отсутствует.
   *
   * @returns {string|null} Идентификатор запроса
   */
  const getSharedEntityRequestId = useCallback(() => {
    if (!sessionStorage.getItem(storageKey)) return null;

    let requestId = sessionStorage.getItem(requestIdStorageKey);

    if (!requestId) {
      requestId = crypto.randomUUID();
      sessionStorage.setItem(requestIdStorageKey, requestId);
    }

    return requestId;
  }, [storageKey, requestIdStorageKey]);

  /**
   * Возвращает получателя, закреплённого за пересылкой.
   *
   * @returns {number|null} Идентификатор получателя
   */
  const getSharedEntityReceiverId = useCallback(() => {
    if (!sessionStorage.getItem(storageKey)) return null;

    const storedReceiverId = sessionStorage.getItem(receiverStorageKey);

    if (storedReceiverId === null) return null;

    const receiverId = Number(storedReceiverId);

    return Number.isSafeInteger(receiverId) && receiverId > 0
      ? receiverId
      : null;
  }, [storageKey, receiverStorageKey]);

  /**
   * Закрепляет получателя при первой попытке отправки.
   *
   * Не позволяет изменить получателя уже начатой пересылки.
   *
   * @param {number} receiverId - Идентификатор получателя
   * @returns {boolean} Разрешена ли отправка получателю
   */
  const bindSharedEntityReceiver = useCallback(
    (receiverId) => {
      if (
        !Number.isSafeInteger(receiverId) ||
        receiverId <= 0 ||
        !sessionStorage.getItem(storageKey)
      ) {
        return false;
      }

      const storedReceiverId = sessionStorage.getItem(receiverStorageKey);

      if (storedReceiverId !== null) {
        return storedReceiverId === String(receiverId);
      }

      sessionStorage.setItem(receiverStorageKey, String(receiverId));

      return true;
    },
    [storageKey, receiverStorageKey]
  );

  /**
   * Возвращает состояние пересылки.
   *
   * Незавершённая отправка после перезапуска приложения считается неудачной.
   *
   * @returns {string|null} Состояние отправки
   */
  const getSharedEntityStatus = useCallback(() => {
    if (!sessionStorage.getItem(storageKey)) return null;

    const storedStatus = sessionStorage.getItem(statusStorageKey);

    if (!storedStatus) return 'pending';

    try {
      const { status, runtimeId } = JSON.parse(storedStatus);

      if (!SHARED_ENTITY_STATUSES.has(status)) return 'failed';

      if (status === 'sending' && runtimeId !== SHARE_ENTITY_RUNTIME_ID) {
        return 'failed';
      }

      return status;
    } catch {
      return 'failed';
    }
  }, [storageKey, statusStorageKey]);

  /**
   * Сохраняет состояние пересылки.
   *
   * @param {string} status - Новое состояние
   * @returns {void}
   */
  const setSharedEntityStatus = useCallback(
    (status) => {
      if (!SHARED_ENTITY_STATUSES.has(status)) return;

      if (!sessionStorage.getItem(storageKey)) return;

      const statusData = {
        status,
        ...(status === 'sending' ? { runtimeId: SHARE_ENTITY_RUNTIME_ID } : {}),
      };

      sessionStorage.setItem(statusStorageKey, JSON.stringify(statusData));
    },
    [storageKey, statusStorageKey]
  );

  /**
   * Удаляет сохранённую сущность и состояние пересылки.
   *
   * @returns {void}
   */
  const clearSharedEntity = useCallback(() => {
    sessionStorage.removeItem(storageKey);
    sessionStorage.removeItem(statusStorageKey);
    sessionStorage.removeItem(requestIdStorageKey);
    sessionStorage.removeItem(receiverStorageKey);
  }, [storageKey, statusStorageKey, requestIdStorageKey, receiverStorageKey]);

  return {
    shareEntity,
    getSharedEntity,
    getSharedEntityRequestId,
    getSharedEntityReceiverId,
    bindSharedEntityReceiver,
    getSharedEntityStatus,
    setSharedEntityStatus,
    clearSharedEntity,
  };
};
