import { getOriginalEntityPath } from './getOriginalEntityPath';

test.each([
  ['post', '/original/post/42'],
  ['photo', '/original/photo/42'],
  ['news', '/original/news/42'],
  ['video', '/original/video/42'],
  ['track', '/original/track/42'],
])('возвращает адрес оригинала типа %s', (type, expected) => {
  expect(getOriginalEntityPath({ type, id: 42 })).toBe(expected);
});

test.each([
  { type: 'message', id: 42 },
  { type: 'post', id: -1 },
  { type: 'news', id: '42' },
  null,
])('не создаёт адрес для неподдерживаемой сущности', (entity) => {
  expect(getOriginalEntityPath(entity)).toBeNull();
});

test('возвращает адрес оригинального комментария', () => {
  expect(getOriginalEntityPath({ type: 'comment', id: 42 })).toBe(
    '/original/comment/42'
  );
});
