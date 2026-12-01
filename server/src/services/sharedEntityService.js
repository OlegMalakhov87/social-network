const postService = require('./postService');
const newsService = require('./newsService');
const { createError } = require('../utils/createError');

const MAX_MESSAGE_LENGTH = 2000;
const SUPPORTED_TYPES = new Set(['post', 'photo', 'news']);
const SHARED_ENTITY_TYPES = new Set([
  'post',
  'photo',
  'news',
  'comment',
  'video',
  'track',
  'message',
]);

/**
 * Определяет, представляет ли содержимое пересылаемую сущность.
 *
 * Проверяет известный тип сущности, не обращаясь к базе данных.
 * Не подтверждает существование сущности и права доступа к ней.
 *
 * @param {string} content - Содержимое сообщения
 * @returns {boolean} Признак структурированной пересылаемой сущности.
 */
const isSharedEntityContent = (content) => {
  if (typeof content !== 'string') return false;

  try {
    const entity = JSON.parse(content);

    return (
      entity !== null &&
      typeof entity === 'object' &&
      !Array.isArray(entity) &&
      SHARED_ENTITY_TYPES.has(entity.type)
    );
  } catch {
    return false;
  }
};

/**
 * Приводит автора сущности к единому формату.
 *
 * @param {Object|null} user - Автор из модели Sequelize
 * @returns {Object|null} Данные автора для карточки.
 */
const normalizeAuthor = (user) => {
  if (!user) return null;

  return {
    id: user.id,
    name: user.name,
    avatarUrl: user.avatarUrl ?? null,
  };
};

/**
 * Преобразует проверенную сущность в содержимое сообщения.
 *
 * @param {Object} entity - Сущность, сформированная сервером
 * @returns {string} JSON-строка для сохранения.
 */
const serializeSharedEntity = (entity) => {
  const content = JSON.stringify(entity);

  if (content.length > MAX_MESSAGE_LENGTH) {
    throw createError(
      'Пересылаемая сущность превышает допустимую длину сообщения',
      400,
      'SHARED_ENTITY_TOO_LARGE'
    );
  }

  return content;
};

/**
 * Проверяет пересылаемую сущность и формирует данные из БД.
 *
 * Для постов и фотографий проверяет публичность.
 * Для фотографий дополнительно проверяет тип записи Post.
 * Обычный текст и остальные типы сущностей пока не изменяет.
 *
 * @param {string} content - Содержимое исходного сообщения
 * @param {number} senderId - Идентификатор отправителя
 * @returns {Promise<string>} Проверенное содержимое сообщения.
 */
const resolveSharedMessageContent = async (content, senderId) => {
  let entity;

  try {
    entity = JSON.parse(content);
  } catch {
    // Обычное сообщение не требует поиска сущности в БД.
    return content;
  }

  if (
    !entity ||
    typeof entity !== 'object' ||
    Array.isArray(entity) ||
    !SUPPORTED_TYPES.has(entity.type)
  ) {
    return content;
  }

  if (!Number.isSafeInteger(entity.id) || entity.id <= 0) {
    throw createError(
      'Некорректный идентификатор сущности',
      400,
      'INVALID_SHARED_ENTITY'
    );
  }

  if (entity.type === 'news') {
    // Новости не имеют поля isPublic и доступны через общий API.
    const { news } = await newsService.getNewsById(entity.id, senderId);

    return serializeSharedEntity({
      id: news.id,
      type: 'news',
      author: normalizeAuthor(news.uploader),
      title: news.title ?? null,
      text: news.text ?? null,
      mediaUrl: news.newsUrl ?? null,
      date: news.updatedAt ?? news.createdAt,
      stats: {
        likesCount: news.likesCount ?? 0,
        viewsCount: news.viewsCount ?? 0,
        commentsCount: news.commentsCount ?? 0,
      },
    });
  }

  // Пост и фотография хранятся в одной модели Post.
  const { post } = await postService.getPostById(entity.id, senderId);

  const isInvalidPhoto = entity.type === 'photo' && post.type !== 'image';

  if (post.isPublic !== true || isInvalidPhoto) {
    // Не подтверждает существование недоступной сущности.
    throw createError('Пост не найден', 404, 'POST_NOT_FOUND');
  }

  const sharedEntity = {
    id: post.id,
    type: entity.type,
    author: normalizeAuthor(post.author),
    title: null,
    mediaUrl: post.postUrl ?? null,
    date: post.updatedAt ?? post.createdAt,
    stats: {
      likesCount: post.likesCount ?? 0,
      commentsCount: post.commentsCount ?? 0,
    },
  };

  if (entity.type === 'post') {
    sharedEntity.text = post.text ?? null;
  }

  return serializeSharedEntity(sharedEntity);
};

module.exports = {
  resolveSharedMessageContent,
  isSharedEntityContent,
};
