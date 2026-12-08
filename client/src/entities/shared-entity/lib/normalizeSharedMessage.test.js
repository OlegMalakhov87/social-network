import { normalizeSharedMessage } from './normalizeSharedMessage';

test.each([
  ['post', 10],
  ['news', 11],
  ['comment', 12],
  ['photo', 13],
  ['video', 14],
  ['track', 15],
])('повторно пересылает оригинал типа %s', (type, originalId) => {
  const message = {
    id: 100,
    content: 'Сохранённая копия публикации',
    sharedEntity: {
      type,
      id: originalId,
      title: 'Старые данные',
    },
  };

  expect(normalizeSharedMessage(message)).toEqual({
    type,
    id: originalId,
  });
});

test('сохраняет автора и дату нормализованного сообщения', () => {
  const message = {
    id: 15,
    sender: {
      id: 4,
      name: 'Иван Петров',
      avatarUrl: null,
    },
    receiverId: 7,
    content: 'Привет!',
    createDate: '2026-12-03T10:00:00.000Z',
    updateDate: '2026-12-03T10:05:00.000Z',
    likesCount: 2,
    isLiked: false,
  };

  const result = normalizeSharedMessage(message);

  expect(result).toEqual({
    id: 15,
    type: 'message',
    author: message.sender,
    title: null,
    mediaUrl: null,
    text: 'Привет!',
    date: message.updateDate,
    stats: {
      likesCount: 2,
      isLiked: false,
    },
  });
});
