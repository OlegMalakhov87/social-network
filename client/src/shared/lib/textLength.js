/**
 * Проверяет, не превышает ли текст заданную длину
 * в кодовых точках Unicode.
 *
 * @param {string} text - Проверяемый текст
 * @param {number} maxLength - Максимальная длина
 * @returns {boolean} Признак допустимой длины
 */
export const isWithinTextLimit = (text, maxLength) =>
  Array.from(text ?? '').length <= maxLength;
