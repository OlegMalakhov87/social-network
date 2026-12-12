const { Op } = require('sequelize');

const {
  sequelize,
  Video,
  User,
  Like,
  Comment,
  UserVideoLibrary,
} = require('../../db/models');
const temporaryMediaService = require('./temporaryMediaService');
const { createError } = require('../utils/createError');
const { pickMediaFields } = require('../utils/pickMediaFields');
const { commentsCountLiteral } = require('../utils/commentsCountLiteral');
const { likeCountLiteral } = require('../utils/likeCountLiteral');
const { fetchLikedIds } = require('../utils/fetchLikedIds');
const {
  deleteEntityWithRelations,
} = require('../utils/deleteEntityWithRelations');
const { assertEntityVisible } = require('../utils/assertEntityVisible');
const { getBlockedUserIds } = require('../utils/getBlockedUserIds');

// Ограничивает сортировку известными полями и закрывает подстановку SQL.
const SORT_MAP = {
  dateDesc: { field: 'createdAt', direction: 'DESC' },
  dateAsc: { field: 'createdAt', direction: 'ASC' },
  viewsDesc: { field: 'viewsCount', direction: 'DESC' },
  viewsAsc: { field: 'viewsCount', direction: 'ASC' },
};

// Поля видео, которые можно обновлять.
const VIDEO_FIELDS = [
  'title',
  'description',
  'videoUrl',
  'thumbnailUrl',
  'previewUrl',
  'category',
  'duration',
  'size',
  'isPublic',
];

const videoService = {
  /**
   * Возвращает публичные видео с фильтром по категории и поиском.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} [params.page=1] - Номер страницы
   * @param {number} [params.limit=30] - Размер страницы
   * @param {string} params.category - Категория
   * @param {string} params.q - Строка поиска
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @param {string} [params.sortKey='dateDesc'] - Ключ сортировки
   * @returns {Promise<Object>} Объект с результатом.
   */
  async getVideos({
    page = 1,
    limit = 30,
    category,
    q,
    currentUserId,
    sortKey = 'dateDesc',
  } = {}) {
    const where = { isPublic: true }; // По умолчанию показываем только публичные.

    const blockedUserIds = await getBlockedUserIds(currentUserId);

    if (blockedUserIds.length > 0) {
      where.uploadedBy = {
        [Op.notIn]: blockedUserIds,
      };
    }

    const sort = SORT_MAP[sortKey] || SORT_MAP.dateDesc;

    if (category && category !== 'all') {
      where.category = { [Op.iLike]: category };
    }

    if (q && q.trim().length >= 2) {
      const searchTerm = `%${q.trim()}%`;
      where[Op.or] = [
        { title: { [Op.iLike]: searchTerm } },
        { description: { [Op.iLike]: searchTerm } },
      ];
    }

    const includes = [
      { model: User, as: 'uploader', attributes: ['id', 'name', 'avatarUrl'] },
    ];

    // Если есть текущий пользователь, добавляет информацию о его библиотеке.
    if (currentUserId) {
      includes.push({
        model: UserVideoLibrary,
        as: 'libraryItems',
        where: { userId: currentUserId },
        required: false,
        attributes: ['id'],
      });
    }

    const { count, rows: videos } = await Video.findAndCountAll({
      where,
      attributes: {
        include: [
          [commentsCountLiteral('Video'), 'commentsCount'],
          [likeCountLiteral('Video'), 'likesCount'],
        ],
      },
      include: includes,
      order: [
        [sort.field, sort.direction],
        ['id', sort.direction],
      ],
      limit: limit,
      offset: (page - 1) * limit,
      distinct: true,
    });

    const videoIds = videos.map((v) => v.id);
    const likedIds = await fetchLikedIds(currentUserId, 'Video', videoIds);

    const formattedVideos = videos.map((video) => {
      const videoData = video.toJSON();
      const libraryEntry = videoData.libraryItems?.[0];
      return {
        ...videoData,
        isInLibrary: !!libraryEntry,
        libraryId: libraryEntry?.id,
        viewsCount: videoData?.viewsCount,
        commentsCount: Number(videoData.commentsCount) || 0,
        likesCount: Number(videoData.likesCount) || 0,
        isLiked: likedIds.has(video.id),
        libraryItems: undefined,
      };
    });

    return {
      videos: formattedVideos,
      pagination: {
        totalVideos: count,
        totalPages: Math.ceil(count / limit),
        currentPage: page,
        hasMore: page * limit < count,
      },
    };
  },

  /**
   * Возвращает видео по ID с проверкой доступа.
   *
   * @param {number} videoId - Идентификатор видео.
   * @param {number} currentUserId - Текущий пользователь.
   * @returns {Promise<Object>} Объект { video }.
   */
  async getVideoById(videoId, currentUserId) {
    await assertEntityVisible(Video, 'Video', videoId, currentUserId);

    const video = await Video.findByPk(videoId, {
      attributes: {
        include: [
          [likeCountLiteral('Video'), 'likesCount'],
          [commentsCountLiteral('Video'), 'commentsCount'],
        ],
      },
      include: [
        {
          model: User,
          as: 'uploader',
          attributes: ['id', 'name', 'avatarUrl'],
        },
      ],
    });

    if (!video) {
      throw createError('Видео не найдено', 404, 'VIDEO_NOT_FOUND');
    }

    const data = video.toJSON();

    const likedIds = await fetchLikedIds(currentUserId, 'Video', [videoId]);

    return {
      video: {
        ...data,
        likesCount: Number(data.likesCount) || 0,
        commentsCount: Number(data.commentsCount) || 0,
        isLiked: likedIds.has(videoId),
      },
    };
  },

  /**
   * Создает видео.
   *
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {Object} videoData - Данные видео
   * @returns {Promise<Object>} Объект с результатом.
   */
  async createVideo(currentUserId, videoData) {
    const media = pickMediaFields(
      {
        videoUrl: videoData.videoUrl,
        previewUrl: videoData.previewUrl,
        thumbnailUrl: videoData.thumbnailUrl,
      },
      ['videoUrl', 'previewUrl', 'thumbnailUrl']
    );

    const dbData = {
      title: videoData.title,
      description: videoData.description,
      videoUrl: videoData.videoUrl,
      thumbnailUrl: videoData.thumbnailUrl,
      previewUrl: videoData.previewUrl,
      category: videoData.category,
      isPublic: videoData.isPublic,
      duration: videoData.duration,
      size: videoData.size,
      uploadedBy: currentUserId,
      viewsCount: 0,
    };

    return sequelize.transaction(async (transaction) => {
      if (media.length > 0) {
        await temporaryMediaService.commitMany(currentUserId, media, {
          transaction,
        });
      }

      const video = await Video.create(dbData, {
        validate: true,
        transaction,
      });

      const libraryItem = await UserVideoLibrary.create(
        {
          userId: currentUserId,
          videoId: video.id,
          isFavorite: true,
          viewsCount: 0,
          lastWatchedAt: null,
        },
        { validate: true, transaction }
      );

      return {
        video: {
          ...video.toJSON(),
          isInLibrary: true,
          libraryId: libraryItem.id,
        },
      };
    });
  },

  /**
   * Обновляет приватность видео.
   *
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {Object} params - Параметры вызова
   * @param {boolean} params.isPublic - Признак публичности
   * @returns {Promise<Object>} Объект с результатом.
   */
  async updateVideoPrivacy(currentUserId, { isPublic }) {
    const [affectedCount] = await Video.update(
      { isPublic },
      { where: { uploadedBy: currentUserId } }
    );

    if (affectedCount === 0) {
      throw createError('Видео не найдены', 404, 'VIDEOS_NOT_FOUND');
    }

    return {
      message: `Приватность видео успешно обновлена: ${affectedCount}`,
    };
  },

  /**
   * Обновляет видео владельца.
   *
   * @param {number} videoId - Идентификатор видео
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {Object} updateData - Данные обновления
   * @returns {Promise<Object>} { video }.
   */
  async updateVideo(videoId, currentUserId, updateData) {
    return sequelize.transaction(async (transaction) => {
      const video = await Video.findByPk(videoId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!video) {
        throw createError('Видео не найдено', 404, 'VIDEO_NOT_FOUND');
      }

      if (video.uploadedBy !== currentUserId) {
        throw createError(
          'Вы не можете редактировать это видео',
          403,
          'FORBIDDEN'
        );
      }

      const dbUpdates = Object.fromEntries(
        VIDEO_FIELDS.filter((field) => Object.hasOwn(updateData, field)).map(
          (field) => [field, updateData[field]]
        )
      );

      if (Object.keys(dbUpdates).length === 0) {
        throw createError(
          'Нет данных для обновления',
          400,
          'NO_FIELDS_TO_UPDATE'
        );
      }

      const mediaFields = ['videoUrl', 'previewUrl', 'thumbnailUrl'];

      const newTemporaryMedia = mediaFields
        .filter((fieldName) => {
          return (
            Object.hasOwn(dbUpdates, fieldName) &&
            dbUpdates[fieldName] &&
            dbUpdates[fieldName] !== video[fieldName]
          );
        })
        .map((fieldName) => ({
          url: dbUpdates[fieldName],
          fieldName,
        }));

      if (newTemporaryMedia.length > 0) {
        await temporaryMediaService.commitMany(
          currentUserId,
          newTemporaryMedia,
          { transaction }
        );
      }

      const updatedVideo = await video.update(dbUpdates, {
        validate: true,
        transaction,
      });

      return {
        video: updatedVideo.toJSON(),
      };
    });
  },

  /**
   * Увеличивает счетчик просмотров видео.
   *
   * @param {number} videoId - Идентификатор видео
   * @returns {Promise<Object>} Объект с результатом.
   */
  async incrementViewsCount(videoId) {
    await Video.increment('viewsCount', {
      by: 1,
      where: { id: videoId },
    });

    return { success: true };
  },

  /**
   * Удаляет видео владельца.
   *
   * @param {number} videoId - Идентификатор видео
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<Object>} Объект с результатом.
   */
  async deleteVideo(videoId, currentUserId) {
    const video = await Video.findOne({
      where: { id: videoId, uploadedBy: currentUserId },
    });

    if (!video) {
      throw createError(
        'Видео не найдено или нет прав на удаление',
        404,
        'VIDEO_NOT_FOUND_OR_FORBIDDEN'
      );
    }

    const result = await deleteEntityWithRelations({
      entity: video,
      targetType: 'Video',
    });

    return {
      message: 'Видео успешно удалено',
      videoId,
      deleted: result.deleted,
    };
  },
};

module.exports = videoService;
