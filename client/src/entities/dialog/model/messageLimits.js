export const MAX_MESSAGE_LENGTH = 2000;

/**
 * Проверяет допустимую длину сообщения по символам Unicode.
 *
 * @param {string} content - Текст сообщения
 * @returns {boolean} Признак допустимой длины
 */
export const isValidMessageLength = (content) =>
  Array.from(content ?? '').length <= MAX_MESSAGE_LENGTH;
