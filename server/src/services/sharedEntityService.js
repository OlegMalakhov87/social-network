const { Op } = require('sequelize');

const { User, Message } = require('../../db/models');
const postService = require('./postService');
const newsService = require('./newsService');
const commentService = require('./commentService');
const videoService = require('./videoService');
const musicService = require('./musicService');
const { createError } = require('../utils/createError');
const { likeCountLiteral } = require('../utils/likeCountLiteral');

const MAX_MESSAGE_LENGTH = 2000; // Максимальная длина сообщения

// Поддерживаемые типы сущностей
const SUPPORTED_TYPES = new Set([
  'post',
  'photo',
  'news',
  'comment',
  'video',
  'track',
  'message',
]);

// Типы сущностей для пересылки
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
 * Проверяет существование и доступность исходной сущности.
 * Обычный текст и неподдерживаемые типы пока возвращает без изменений.
 *
 * @param {string} content - Содержимое исходного сообщения
 * @param {number} senderId - Идентификатор отправителя
 * @param {number} receiverId - Идентификатор получателя
 * @returns {Promise<string>} Проверенное содержимое сообщения.
 */
const resolveSharedMessageContent = async (content, senderId, receiverId) => {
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

  if (entity.type === 'message') {
    // Читает оригинал только из переписки, доступной отправителю.
    const sourceMessage = await Message.findOne({
      attributes: {
        include: [[likeCountLiteral('Message'), 'likesCount']],
      },
      where: {
        id: entity.id,
        [Op.or]: [
          {
            senderId,
            deletedBySender: false,
          },
          {
            receiverId: senderId,
            deletedByReceiver: false,
          },
        ],
      },
      include: [
        {
          model: User,
          as: 'sender',
          attributes: ['id', 'name', 'avatarUrl'],
        },
      ],
    });

    if (!sourceMessage) {
      throw createError('Сообщение не найдено', 404, 'MESSAGE_NOT_FOUND');
    }

    // Вложенную пересылку для сообщений пока не поддерживаем.
    // Не копируем старый снимок сущности без повторной проверки.
    if (isSharedEntityContent(sourceMessage.content)) {
      throw createError(
        'Повторная пересылка вложенной сущности пока не поддерживается',
        400,
        'NESTED_SHARE_NOT_SUPPORTED'
      );
    }

    // Все данные оригинала берём из БД, а не из запроса.
    return serializeSharedEntity({
      id: sourceMessage.id,
      type: 'message',
      author: normalizeAuthor(sourceMessage.sender),
      title: null,
      text: sourceMessage.content,
      mediaUrl: null,
      date: sourceMessage.updatedAt ?? sourceMessage.createdAt,
      stats: {
        likesCount: Number(sourceMessage.likesCount) ?? 0,
        isLiked: sourceMessage.isLiked,
      },
    });
  }

  if (entity.type === 'video') {
    // Проверяет доступ к видео для обоих участников.
    const { video } = await videoService.getVideoById(entity.id, senderId);

    await videoService.getVideoById(entity.id, receiverId);

    // Все поля формируются сервером, независимо от содержимого запроса.
    return serializeSharedEntity({
      id: video.id,
      type: 'video',
      mediaType: 'video',
      mediaUrl: video.videoUrl,
      videoUrl: video.videoUrl,
      thumbnailUrl: video.thumbnailUrl ?? null,
      previewUrl: video.previewUrl ?? null,
      author: normalizeAuthor(video.uploader),
      title: video.title ?? null,
      text: video.description ?? null,
      duration: video.duration ?? null,
      date: video.updatedAt ?? video.createdAt,
      stats: {
        likesCount: Number(video.likesCount) ?? 0,
        commentsCount: Number(video.commentsCount) ?? 0,
        isLiked: video.isLiked,
        viewsCount: Number(video.viewsCount) ?? 0,
      },
    });
  }

  if (entity.type === 'track') {
    // Проверяет доступ к треку для обоих участников.
    const { track } = await musicService.getMusicById(entity.id, senderId);

    await musicService.getMusicById(entity.id, receiverId);

    // Формирует единый формат карточки, сохраняя поля для плееров.
    return serializeSharedEntity({
      id: track.id,
      type: entity.type,
      mediaType: 'audio',
      mediaUrl: track.audioUrl,
      author: normalizeAuthor(track.uploader),
      title: track.title,
      text: track.description ?? null,
      audioUrl: track.audioUrl,
      coverUrl: track.coverUrl ?? null,
      artist: track.artist,
      duration: track.duration,
      date: track.updatedAt ?? track.createdAt,
      stats: {
        likesCount: Number(track.likesCount) ?? 0,
        commentsCount: Number(track.commentsCount) ?? 0,
        isLiked: track.isLiked,
        playsCount: Number(track.playsCount) ?? 0,
      },
    });
  }

  if (entity.type === 'comment') {
    // Проверяет доступ к комментариям для обоих участников.
    const { comment } = await commentService.getCommentById(
      entity.id,
      senderId
    );

    await commentService.getCommentById(entity.id, receiverId);

    // Все поля формируются сервером, независимо от содержимого запроса.
    return serializeSharedEntity({
      id: comment.id,
      type: 'comment',
      author: normalizeAuthor(comment.author),
      title: null,
      text: comment.text,
      mediaUrl: null,
      targetType: comment.targetType,
      targetId: comment.targetId,
      date: comment.updatedAt ?? comment.createdAt,
      stats: {
        likesCount: Number(comment.likesCount) ?? 0,
        isLiked: comment.isLiked,
      },
    });
  }

  if (entity.type === 'news') {
    // Новости не имеют поля isPublic и доступны через общий API.
    const { news } = await newsService.getNewsById(entity.id, senderId);

    return serializeSharedEntity({
      id: news.id,
      type: 'news',
      mediaType: news.type,
      thumbnailUrl: news.type === 'video' ? (news.thumbnailUrl ?? null) : null,
      previewUrl: news.type === 'video' ? (news.previewUrl ?? null) : null,
      author: normalizeAuthor(news.uploader),
      title: news.title ?? null,
      text: news.text ?? null,
      mediaUrl: news.newsUrl ?? null,
      date: news.updatedAt ?? news.createdAt,
      stats: {
        likesCount: Number(news.likesCount) ?? 0,
        viewsCount: Number(news.viewsCount) ?? 0,
        commentsCount: Number(news.commentsCount) ?? 0,
        isLiked: news.isLiked,
      },
    });
  }

  // Проверяет доступ к посту для обоих участников.
  const { post } = await postService.getPostById(entity.id, senderId);

  await postService.getPostById(entity.id, receiverId);

  const isInvalidPhoto = entity.type === 'photo' && post.type !== 'image';

  if (isInvalidPhoto) {
    throw createError('Пост не найден', 404, 'POST_NOT_FOUND');
  }

  const sharedEntity = {
    id: post.id,
    type: entity.type,
    mediaType: post.type,
    thumbnailUrl: post.type === 'video' ? (post.thumbnailUrl ?? null) : null,
    previewUrl: post.type === 'video' ? (post.previewUrl ?? null) : null,
    author: normalizeAuthor(post.author),
    title: null,
    mediaUrl: post.postUrl ?? null,
    date: post.updatedAt ?? post.createdAt,
    stats: {
      likesCount: Number(post.likesCount) ?? 0,
      commentsCount: Number(post.commentsCount) ?? 0,
      isLiked: post.isLiked,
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
