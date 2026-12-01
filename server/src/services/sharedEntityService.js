
const postService = require('./postService');
const { createError } = require('../utils/createError');

const MAX_MESSAGE_LENGTH = 2000;

/**
 * Проверяет пересылаемый пост и формирует его содержимое из данных БД.
 *
 * Обычный текст и остальные типы сущностей пока возвращает без изменений.
 * Пересылать можно только существующие публичные посты.
 *
 * @param {string} content - Содержимое сообщения
 * @param {number} senderId - Идентификатор отправителя
 * @returns {Promise<string>} Проверенное содержимое сообщения.
 */
const resolveSharedMessageContent = async (content, senderId) => {
  let entity;

  try {
    entity = JSON.parse(content);
  } catch {
    // Обычное текстовое сообщение не требует проверки сущности.
    return content;
  }

  if (
    !entity ||
    typeof entity !== 'object' ||
    Array.isArray(entity) ||
    entity.type !== 'post'
  ) {
    return content;
  }

  if (!Number.isSafeInteger(entity.id) || entity.id <= 0) {
    throw createError(
      'Некорректный идентификатор поста',
      400,
      'INVALID_SHARED_ENTITY'
    );
  }

  // Проверяет существование поста и право отправителя на его чтение.
  const { post } = await postService.getPostById(entity.id, senderId);

  // Кнопка «Поделиться» доступна только для публичных постов.
  // Сервер повторяет это ограничение независимо от интерфейса.
  if (post.isPublic !== true) {
    throw createError('Пост не найден', 404, 'POST_NOT_FOUND');
  }

  // Формирует содержимое только из достоверных серверных данных.
  const sharedPost = {
    id: post.id,
    type: 'post',
    author: post.author
      ? {
          id: post.author.id,
          name: post.author.name,
          avatarUrl: post.author.avatarUrl,
        }
      : null,
    title: null,
    text: post.text ?? null,
    mediaUrl: post.postUrl ?? null,
    date: post.updatedAt ?? post.createdAt,
    stats: {
      likesCount: post.likesCount ?? 0,
      commentsCount: post.commentsCount ?? 0,
    },
  };

  const normalizedContent = JSON.stringify(sharedPost);

  if (normalizedContent.length > MAX_MESSAGE_LENGTH) {
    throw createError(
      'Пересылаемый пост превышает допустимую длину сообщения',
      400,
      'SHARED_ENTITY_TOO_LARGE'
    );
  }

  return normalizedContent;
};

module.exports = { resolveSharedMessageContent };
