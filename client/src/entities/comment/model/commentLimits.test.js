import { isValidCommentLength, MAX_COMMENT_LENGTH } from './commentLimits';

test('Ограничение длины комментария составляет 2000 символов', () => {
  expect(MAX_COMMENT_LENGTH).toBe(2000);
});

test('Разрешает ровно 2000 символов', () => {
  expect(isValidCommentLength('а'.repeat(2000))).toBe(true);
});

test('Запрещает 2001 символ', () => {
  expect(isValidCommentLength('а'.repeat(2001))).toBe(false);
});

test('Корректно считает эмодзи', () => {
  expect(isValidCommentLength('😀'.repeat(2000))).toBe(true);
  expect(isValidCommentLength('😀'.repeat(2001))).toBe(false);
});

test('Пустой текст не нарушает ограничение длины', () => {
  expect(isValidCommentLength('')).toBe(true);
  expect(isValidCommentLength(null)).toBe(true);
});
