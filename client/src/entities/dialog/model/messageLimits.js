import { isWithinTextLimit } from '../../../shared/lib';

export const MAX_MESSAGE_LENGTH = 2000;

/**
 * Проверяет допустимую длину сообщения по символам Unicode.
 *
 * @param {string} content - Текст сообщения
 * @returns {boolean} Признак допустимой длины
 */
export const isValidMessageLength = (content) =>
  isWithinTextLimit(content, MAX_MESSAGE_LENGTH);
