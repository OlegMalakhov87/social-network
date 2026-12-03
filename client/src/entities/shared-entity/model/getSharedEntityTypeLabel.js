const ENTITY_TYPE_LABELS = {
  post: 'Пост',
  news: 'Новость',
  comment: 'Комментарий',
  photo: 'Фото',
  video: 'Видео',
  track: 'Трек',
  message: 'Сообщение',
};

/**
 * Возвращает название типа пересланной сущности.
 *
 * @param {Object|null} entity - Пересланная сущность.
 * @returns {string} Название типа для интерфейса.
 */
export const getSharedEntityTypeLabel = (entity) => {
  return ENTITY_TYPE_LABELS[entity?.type] ?? 'Материал';
};
