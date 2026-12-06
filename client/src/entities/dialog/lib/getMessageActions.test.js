import { getMessageActions } from './getMessageActions';

const message = {
  id: 100,
  isLiked: false,
  likesCount: 0,
};

test('разрешает пересылку обычного сообщения', () => {
  const actions = getMessageActions({
    message,
    isOwn: false,
  });

  expect(actions.map(({ key }) => key)).toContain('share');
});

test('разрешает повторную пересылку публикации', () => {
  const actions = getMessageActions({
    message,
    isOwn: false,
    sharedEntity: { type: 'news', id: 42 },
  });

  expect(actions.map(({ key }) => key)).toContain('share');
});

test('скрывает пересылку вложенного личного сообщения', () => {
  const actions = getMessageActions({
    message,
    isOwn: false,
    sharedEntity: { type: 'message', id: 42 },
  });

  expect(actions.map(({ key }) => key)).not.toContain('share');
});
