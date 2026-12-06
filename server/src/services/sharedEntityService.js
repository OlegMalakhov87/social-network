const { Op } = require('sequelize');

const {
  Like,
  Comment,
  Video,
  Music,
  User,
  Message,
} = require('../../db/models');
const postService = require('./postService');
const newsService = require('./newsService');
const commentService = require('./commentService');
const {
  assertEntityVisible,
  VISIBLE_MODELS,
} = require('../utils/assertEntityVisible');
const { createError } = require('../utils/createError');

const MAX_MESSAGE_LENGTH = 2000;
const SUPPORTED_TYPES = new Set([
  'post',
  'photo',
  'news',
  'comment',
  'video',
  'track',
  'message',
]);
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
 * Для видео и треков пересылка разрешена только при isPublic=true.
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

    // Вложенную пересылку пока не поддерживаем.
    // Не копируем старый снимок сущности без повторной проверки.
    if (isSharedEntityContent(sourceMessage.content)) {
      throw createError(
        'Повторная пересылка вложенной сущности пока не поддерживается',
        400,
        'NESTED_SHARE_NOT_SUPPORTED'
      );
    }

    const likesCount = await Like.count({
      where: {
        targetType: 'Message',
        targetId: sourceMessage.id,
      },
    });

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
        likesCount,
      },
    });
  }

  if (entity.type === 'video' || entity.type === 'track') {
    const isVideo = entity.type === 'video';
    const model = isVideo ? Video : Music;
    const dbType = isVideo ? 'Video' : 'Music';

    // Получает исходную запись вместе с владельцем.
    const media = await model.findByPk(entity.id, {
      include: [
        {
          model: User,
          as: 'uploader',
          attributes: ['id', 'name', 'avatarUrl'],
        },
      ],
    });

    if (!media) {
      throw createError(
        'Медиа недоступно для пересылки',
        404,
        'SHARED_MEDIA_NOT_FOUND'
      );
    }

    try {
      // Отправитель должен иметь доступ к оригиналу.
      await assertEntityVisible(model, dbType, media.id, senderId);

      // Получатель также должен иметь доступ.
      await assertEntityVisible(model, dbType, media.id, receiverId);
    } catch (error) {
      if (error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND') {
        throw createError(
          'Медиа недоступно для пересылки',
          404,
          'SHARED_MEDIA_NOT_FOUND'
        );
      }

      throw error;
    }

    const [likesCount, commentsCount] = await Promise.all([
      Like.count({
        where: {
          targetType: dbType,
          targetId: media.id,
        },
      }),
      Comment.count({
        where: {
          targetType: dbType,
          targetId: media.id,
        },
      }),
    ]);

    // Формирует единый формат карточки, сохраняя поля для плееров.
    return serializeSharedEntity({
      id: media.id,
      type: entity.type,
      mediaType: isVideo ? 'video' : 'audio',
      author: normalizeAuthor(media.uploader),
      title: media.title,
      text: media.description ?? null,
      mediaUrl: isVideo ? media.videoUrl : media.audioUrl,
      duration: media.duration,
      date: media.updatedAt ?? media.createdAt,

      ...(isVideo
        ? {
            videoUrl: media.videoUrl,
            thumbnailUrl: media.thumbnailUrl,
            previewUrl: media.previewUrl,
          }
        : {
            audioUrl: media.audioUrl,
            coverUrl: media.coverUrl ?? null,
            artist: media.artist,
          }),

      stats: {
        likesCount,
        commentsCount,
        ...(isVideo
          ? { viewsCount: media.viewsCount ?? 0 }
          : { playsCount: media.playsCount ?? 0 }),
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

    // Комментарии приватных постов, видео и треков не пересылаются,
    // даже если оба участника имеют доступ через дружбу.
    if (comment.targetType !== 'News') {
      const parentModel = VISIBLE_MODELS[comment.targetType];

      const parent = await parentModel.findByPk(comment.targetId, {
        attributes: ['id', 'isPublic'],
      });

      if (!parent || parent.isPublic !== true) {
        throw createError('Комментарий не найден', 404, 'COMMENT_NOT_FOUND');
      }
    }

    const likesCount = await Like.count({
      where: {
        targetType: 'Comment',
        targetId: comment.id,
      },
    });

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
        likesCount,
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
        likesCount: news.likesCount ?? 0,
        viewsCount: news.viewsCount ?? 0,
        commentsCount: news.commentsCount ?? 0,
      },
    });
  }

  const { post } = await postService.getPostById(entity.id, senderId);

  // Получатель тоже должен иметь право читать оригинал.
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
