/** Структуры данных на границе их использования.
 * Set хранит допустимые типы сущностей
 */
const SHARED_ENTITY_TYPES = new Set([
  'post',
  'news',
  'comment',
  'photo',
  'video',
  'track',
  'message',
]);

/**
 * Разбирает переданную сущность из строки JSON или объекта.
 *
 * @param {string|Object|null|undefined} data - Строка JSON или объект
 * @returns {Object|null} Разобранная сущность или null.
 */
export const parseSharedEntity = (data) => {
  let entity = data;

  if (typeof data === 'string') {
    try {
      entity = JSON.parse(data);
    } catch {
      return null;
    }
  }

  if (!entity || typeof entity !== 'object' || Array.isArray(entity)) {
    return null;
  }

  if (
    !SHARED_ENTITY_TYPES.has(entity.type) ||
    !Number.isSafeInteger(entity.id) ||
    entity.id <= 0
  ) {
    return null;
  }

  return entity;
};
