/**
 * Подготавливает обычное сообщение к пересылке.
 *
 * Принимает сообщение после normalizeMessages().
 * Сервер самостоятельно проверяет оригинал и формирует
 * окончательные данные пересланной сущности.
 *
 * @param {Object} message - Нормализованное сообщение.
 * @returns {Object} Данные для пересылки.
 */
export const normalizeSharedMessage = (message) => ({
  id: message.id,
  type: 'message',
  author: message.sender ?? null,
  title: null,
  mediaUrl: null,
  text: message.content ?? null,
  date: message.updateDate ?? message.createDate ?? null,
  stats: {
    likesCount: message.likesCount ?? 0,
  },
});
