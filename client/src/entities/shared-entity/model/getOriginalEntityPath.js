/**
 * Возвращает адрес страницы оригинальной сущности.
 *
 * Пока поддерживает посты, фотографии, новости и комментарии.
 *
 * @param {Object|null} entity - Пересланная сущность.
 * @returns {string|null} Адрес или null.
 */
export const getOriginalEntityPath = (entity) => {
  const id = entity?.id;

  if (!Number.isSafeInteger(id) || id <= 0) {
    return null;
  }

  switch (entity.type) {
    case 'post':
    case 'photo':
    case 'news':
    case 'comment':
      return `/original/${entity.type}/${id}`;

    default:
      return null;
  }
};
