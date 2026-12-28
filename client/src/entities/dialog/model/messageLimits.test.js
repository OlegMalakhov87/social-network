import { isValidMessageLength } from './messageLimits';

test('Разрешает ровно 2000 символов', () => {
  expect(isValidMessageLength('а'.repeat(2000))).toBe(true);
});

test('Запрещает 2001 символ', () => {
  expect(isValidMessageLength('а'.repeat(2001))).toBe(false);
});

test('Корректно считает эмодзи', () => {
  expect(isValidMessageLength('😀'.repeat(2000))).toBe(true);
  expect(isValidMessageLength('😀'.repeat(2001))).toBe(false);
});
