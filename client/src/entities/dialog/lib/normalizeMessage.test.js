import { normalizeSharedMessage } from '../../shared-entity/lib/normalizeSharedMessage';
import { normalizeMessages } from './normalizeMessage';

describe('normalizeMessages', () => {
  test('распознаёт пересланную сущность', () => {
    const entity = {
      id: 42,
      type: 'post',
      text: 'Тестовый пост',
    };

    const message = normalizeMessages({
      id: 1,
      content: JSON.stringify(entity),
    });

    expect(message.sharedEntity).toEqual(entity);
  });

  test('оставляет обычное сообщение текстовым', () => {
    const message = normalizeMessages({
      id: 2,
      content: 'Привет!',
    });

    expect(message.sharedEntity).toBeNull();
    expect(message.content).toBe('Привет!');
  });

  test('не принимает произвольный JSON за сущность', () => {
    const message = normalizeMessages({
      id: 3,
      content: '{"hello":"world"}',
    });

    expect(message.sharedEntity).toBeNull();
  });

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
});
