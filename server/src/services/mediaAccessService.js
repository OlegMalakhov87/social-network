const { Op } = require('sequelize');

const {
  Post,
  Music,
  Video,
  News,
  TemporaryMedia,
  User,
} = require('../../db/models');

const { createError } = require('../utils/createError');
const { assertEntityVisible } = require('../utils/assertEntityVisible');
const { getBlockedUserIds } = require('../utils/getBlockedUserIds');

/**
 * Проверяет доступ к медиафайлу через связанные сущности.
 *
 * @param {Object} params - Параметры проверки
 * @param {import('sequelize').ModelStatic} params.model - Модель Sequelize
 * @param {string} params.dbType - Тип сущности
 * @param {string[]} params.mediaFields - Поля с URL медиафайлов
 * @param {string} params.mediaUrl - URL медиафайла
 * @param {number} params.currentUserId - Идентификатор пользователя
 * @returns {Promise<void>} Завершает проверку доступа.
 */
const assertEntityMediaAccess = async ({
  model,
  dbType,
  mediaFields,
  mediaUrl,
  currentUserId,
}) => {
  if (!mediaUrl) {
    throw createError('URL медиафайла не указан', 400, 'MEDIA_URL_REQUIRED');
  }

  const entities = await model.findAll({
    where: {
      [Op.or]: mediaFields.map((field) => ({
        [field]: mediaUrl,
      })),
    },
    attributes: ['id'],
  });

  for (const entity of entities) {
    try {
      await assertEntityVisible(model, dbType, entity.id, currentUserId);
      return;
    } catch (error) {
      if (error.statusCode !== 404 || error.code !== 'ENTITY_NOT_FOUND') {
        throw error;
      }
    }
  }

  throw createError('Медиафайл не найден', 404, 'MEDIA_NOT_FOUND');
};

/**
 * Определяет тип медиафайла по URL.
 *
 * @param {string} mediaUrl - URL медиафайла
 * @returns {string} Тип медиафайла
 */
const getMediaType = (mediaUrl) => {
  if (mediaUrl.startsWith('/uploads/posts/')) {
    return 'post';
  }
  if (mediaUrl.startsWith('/uploads/music/')) {
    return 'music';
  }
  if (mediaUrl.startsWith('/uploads/videos/')) {
    return 'video';
  }
  if (mediaUrl.startsWith('/uploads/news/')) {
    return 'news';
  }
  if (mediaUrl.startsWith('/uploads/avatars/')) {
    return 'avatar';
  }

  return null;
};

const mediaAccessService = {
  /**
   * Проверяет доступ к посту по URL медиафайла.
   *
   * @param {string} mediaUrl - URL медиафайла
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<void>}
   */
  async assertPostMediaAccess(mediaUrl, currentUserId) {
    return assertEntityMediaAccess({
      model: Post,
      dbType: 'Post',
      mediaFields: ['postUrl', 'previewUrl', 'thumbnailUrl'],
      mediaUrl,
      currentUserId,
    });
  },

  /**
   * Проверяет доступ к музыке по URL медиафайла.
   *
   * @param {string} mediaUrl - URL медиафайла
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<void>}
   */
  async assertMusicMediaAccess(mediaUrl, currentUserId) {
    return assertEntityMediaAccess({
      model: Music,
      dbType: 'Music',
      mediaFields: ['audioUrl', 'coverUrl'],
      mediaUrl,
      currentUserId,
    });
  },

  /**
   * Проверяет доступ к видео по URL медиафайла.
   *
   * @param {string} mediaUrl - URL медиафайла
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<void>}
   */
  async assertVideoMediaAccess(mediaUrl, currentUserId) {
    return assertEntityMediaAccess({
      model: Video,
      dbType: 'Video',
      mediaFields: ['videoUrl', 'previewUrl', 'thumbnailUrl'],
      mediaUrl,
      currentUserId,
    });
  },

  /**
   * Проверяет доступ к новости по URL медиафайла.
   *
   * @param {string} mediaUrl - URL медиафайла
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<void>}
   */
  async assertNewsMediaAccess(mediaUrl, currentUserId) {
    return assertEntityMediaAccess({
      model: News,
      dbType: 'News',
      mediaFields: ['newsUrl', 'previewUrl', 'thumbnailUrl'],
      mediaUrl,
      currentUserId,
    });
  },

  /**
   * Проверяет доступ к временному медиафайлу по URL медиафайла.
   *
   * @param {string} mediaUrl - URL медиафайла
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<void>}
   */
  async assertTemporaryMediaAccess(mediaUrl, currentUserId) {
    if (!mediaUrl) {
      throw createError('URL медиафайла не указан', 400, 'MEDIA_URL_REQUIRED');
    }

    const temporaryMedia = await TemporaryMedia.findOne({
      where: {
        url: mediaUrl,
        userId: currentUserId,
        expiresAt: {
          [Op.gt]: new Date(),
        },
      },
      attributes: ['id'],
    });

    if (!temporaryMedia) {
      throw createError('Медиафайл не найден', 404, 'MEDIA_NOT_FOUND');
    }
  },

  /**
   * Проверяет доступ к аватару по URL медиафайла.
   *
   * @param {string} mediaUrl - URL медиафайла
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<void>}
   */
  async assertAvatarMediaAccess(mediaUrl, currentUserId) {
    if (!mediaUrl) {
      throw createError('URL медиафайла не указан', 400, 'MEDIA_URL_REQUIRED');
    }

    const users = await User.findAll({
      where: { avatarUrl: mediaUrl },
      attributes: ['id'],
    });

    if (users.length === 0) {
      throw createError('Медиафайл не найден', 404, 'MEDIA_NOT_FOUND');
    }

    const blockedUserIds = await getBlockedUserIds(currentUserId);

    const hasVisibleOwner = users.some(
      (user) => !blockedUserIds.includes(user.id)
    );

    if (!hasVisibleOwner) {
      throw createError('Медиафайл не найден', 404, 'MEDIA_NOT_FOUND');
    }
  },

  /**
   * Проверяет доступ к медиафайлу по URL.
   *
   * @param {string} mediaUrl - URL медиафайла
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<void>}
   * @throws {Error} Если URL медиафайла не указан, неизвестный тип медиафайла или медиафайл не найден
   */
  async assertMediaAccess(mediaUrl, currentUserId) {
    if (!mediaUrl) {
      throw createError('URL медиафайла не указан', 400, 'MEDIA_URL_REQUIRED');
    }

    const mediaType = getMediaType(mediaUrl);

    if (!mediaType) {
      throw createError('Медиафайл не найден', 404, 'MEDIA_NOT_FOUND');
    }

    try {
      await this.assertTemporaryMediaAccess(mediaUrl, currentUserId);
      return;
    } catch (error) {
      if (error.statusCode !== 404 || error.code !== 'MEDIA_NOT_FOUND') {
        throw error;
      }
    }

    switch (mediaType) {
      case 'post':
        return this.assertPostMediaAccess(mediaUrl, currentUserId);
      case 'music':
        return this.assertMusicMediaAccess(mediaUrl, currentUserId);
      case 'video':
        return this.assertVideoMediaAccess(mediaUrl, currentUserId);
      case 'news':
        return this.assertNewsMediaAccess(mediaUrl, currentUserId);
      case 'avatar':
        return this.assertAvatarMediaAccess(mediaUrl, currentUserId);
      default:
        throw createError(
          'Неизвестный тип медиафайла',
          400,
          'UNKNOWN_MEDIA_TYPE'
        );
    }
  },
};

module.exports = mediaAccessService;
