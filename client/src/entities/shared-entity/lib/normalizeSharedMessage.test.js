
import { normalizeSharedMessage } from './normalizeSharedMessage';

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
    },
  });
});
