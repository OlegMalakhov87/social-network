/**
 * Подготавливает сообщение к пересылке.
 *
 * Обычное сообщение преобразует в ссылку на сообщение.
 * Для ранее пересланной сущности возвращает её исходные
 * тип и ID, чтобы сервер повторно проверил оригинал.
 *
 * @param {Object} message - Нормализованное сообщение.
 * @returns {Object} Данные для пересылки.
 */
export const normalizeSharedMessage = (message) => {
  const sharedEntity = message.sharedEntity;

  if (sharedEntity && sharedEntity.type !== 'message') {
    return {
      type: sharedEntity.type,
      id: sharedEntity.id,
    };
  }

  return {
    id: message.id,
    type: 'message',
    author: message.sender ?? null,
    title: null,
    mediaUrl: null,
    text: message.content ?? null,
    date: message.updateDate ?? message.createDate ?? null,
    stats: {
      likesCount: message.likesCount ?? 0,
      isLiked: message.isLiked ?? false,
    },
  };
};
