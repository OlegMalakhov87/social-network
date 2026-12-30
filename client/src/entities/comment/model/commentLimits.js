import { isWithinTextLimit } from '../../../shared/lib';

export const MAX_COMMENT_LENGTH = 2000;

/**
 * Проверяет допустимую длину комментария по кодовым точкам Unicode.
 *
 * @param {string} text - Текст комментария
 * @returns {boolean} Признак допустимой длины
 */
export const isValidCommentLength = (text) =>
  isWithinTextLimit(text, MAX_COMMENT_LENGTH);
