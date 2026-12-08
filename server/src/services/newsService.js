const { Op } = require('sequelize');

const { sequelize, News, Like, Comment, User } = require('../../db/models');
const temporaryMediaService = require('./temporaryMediaService');
const { createError } = require('../utils/createError');
const { pickMediaFields } = require('../utils/pickMediaFields');
const { commentsCountLiteral } = require('../utils/commentsCountLiteral');
const { likeCountLiteral } = require('../utils/likeCountLiteral');
const { fetchLikedIds } = require('../utils/fetchLikedIds');
const {
  deleteEntityWithRelations,
} = require('../utils/deleteEntityWithRelations');
const { validateMedia } = require('../utils/validateMedia');
const { assertEntityVisible } = require('../utils/assertEntityVisible');

/**
 * Ограничивает сортировку известными полями и закрывает подстановку SQL.
 */
const SORT_MAP = {
  dateDesc: { field: 'publishedAt', direction: 'DESC' },
  dateAsc: { field: 'publishedAt', direction: 'ASC' },
  viewsDesc: { field: 'viewsCount', direction: 'DESC' },
  viewsAsc: { field: 'viewsCount', direction: 'ASC' },
};

/**
 * Задает срок хранения новости до архивации.
 */
const NEWS_RETENTION_DAYS = 30;

/**
 * Перечисляет поля новости, которые можно обновлять.
 */
const NEWS_FIELDS = [
  'title',
  'text',
  'type',
  'source',
  'category',
  'newsUrl',
  'previewUrl',
  'thumbnailUrl',
];

const newsService = {
  /**
   * Возвращает список новостей.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} [params.page=1] - Номер страницы
   * @param {number} [params.limit=30] - Размер страницы
   * @param {string} [params.sortKey='dateDesc'] - Ключ сортировки
   * @param {string} params.category - Категория
   * @param {string} params.q - Строка поиска
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<Object>} { news, pagination }.
   */
  async getNews({
    page = 1,
    limit = 30,
    sortKey = 'dateDesc',
    category,
    q,
    currentUserId,
  } = {}) {
    const where = {}; // По умолчанию показываем только публичные.

    const sort = SORT_MAP[sortKey] || SORT_MAP.dateDesc;

    const hasSearch = Boolean(q && q.trim().length >= 2);

    if (!hasSearch) {
      where.archivedAt = null;
    }

    if (category && category !== 'all') {
      where.category = category;
    }

    if (hasSearch) {
      const searchTerm = `%${q.trim()}%`;

      where[Op.or] = [
        { title: { [Op.iLike]: searchTerm } },
        { text: { [Op.iLike]: searchTerm } },
      ];
    }

    const { count, rows: news } = await News.findAndCountAll({
      where,
      attributes: {
        exclude: ['externalUrl', 'externalId', 'archivedAt', 'origin'],
        include: [
          [commentsCountLiteral('News'), 'commentsCount'],
          [likeCountLiteral('News'), 'likesCount'],
        ],
      },
      include: [
        {
          model: User,
          as: 'uploader',
          attributes: ['id', 'name', 'avatarUrl'],
        },
      ],
      order: [
        [sort.field, sort.direction],
        ['id', sort.direction],
      ],
      limit: limit,
      offset: (page - 1) * limit,
      distinct: true,
    });

    const newsIds = news.map((n) => n.id);
    const likedIds = await fetchLikedIds(currentUserId, 'News', newsIds);

    return {
      news: news.map((item) => {
        const data = item.toJSON();
        return {
          ...data,
          likesCount: Number(data.likesCount) || 0,
          isLiked: likedIds.has(item.id),
          commentsCount: Number(data.commentsCount) || 0,
        };
      }),
      pagination: {
        totalNews: count,
        totalPages: Math.ceil(count / limit),
        currentPage: page,
        hasMore: page * limit < count,
      },
    };
  },

  /**
   * Возвращает новость по идентификатору для кнопки «Поделиться».
   *
   * @param {number} newsId - Идентификатор новости
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<Object>} { news }.
   */
  async getNewsById(newsId, currentUserId) {
    await assertEntityVisible(News, 'News', newsId, currentUserId);

    const news = await News.findByPk(newsId, {
      attributes: {
        exclude: ['externalUrl', 'externalId', 'archivedAt', 'origin'],
        include: [
          [commentsCountLiteral('News'), 'commentsCount'],
          [likeCountLiteral('News'), 'likesCount'],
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

    if (!news) {
      throw createError('Новость не найдена', 404, 'NEWS_NOT_FOUND');
    }

    const data = news.toJSON();

    const likedIds = await fetchLikedIds(currentUserId, 'News', [newsId]);

    return {
      news: {
        ...data,
        likesCount: Number(data.likesCount) || 0,
        commentsCount: Number(data.commentsCount) || 0,
        isLiked: likedIds.has(newsId),
      },
    };
  },

  /**
   * Создает новость от имени текущего пользователя.
   *
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {Object} newsData - Данные новости
   * @returns {Promise<Object>} { news }.
   */
  async createNews(currentUserId, newsData) {
    validateMedia({
      type: newsData.type,
      mediaUrl: newsData.newsUrl,
      previewUrl: newsData.previewUrl,
      thumbnailUrl: newsData.thumbnailUrl,
    });

    const media = pickMediaFields(
      {
        newsUrl: newsData.newsUrl,
        previewUrl: newsData.previewUrl,
        thumbnailUrl: newsData.thumbnailUrl,
      },
      ['newsUrl', 'previewUrl', 'thumbnailUrl']
    );

    const dbData = {
      uploadedBy: currentUserId,
      title: newsData.title,
      text: newsData.text,
      category: newsData.category,
      type: newsData.type,
      newsUrl: newsData.newsUrl,
      previewUrl: newsData.previewUrl,
      thumbnailUrl: newsData.thumbnailUrl,
      source: newsData.source,
      origin: 'manual',
      externalUrl: null,
      externalId: null,
      publishedAt: new Date(),
      isEdited: false,
      archivedAt: null,
      viewsCount: 0,
    };

    return sequelize.transaction(async (transaction) => {
      if (media.length > 0) {
        await temporaryMediaService.commitMany(currentUserId, media, {
          transaction,
        });
      }

      const news = await News.create(dbData, { validate: true, transaction });

      const newsWithAuthor = await News.findByPk(news.id, {
        attributes: {
          exclude: ['externalUrl', 'externalId', 'archivedAt', 'origin'],
        },
        include: [
          {
            model: User,
            as: 'uploader',
            attributes: ['id', 'name', 'avatarUrl'],
          },
        ],
        transaction,
      });

      return { news: newsWithAuthor.toJSON() };
    });
  },

  /**
   * Обновляет новость владельца.
   *
   * @param {number} newsId - Идентификатор новости
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {Object} updateData - Данные обновления
   * @returns {Promise<Object>} { news }.
   */
  async updateNews(newsId, currentUserId, updateData) {
    return sequelize.transaction(async (transaction) => {
      const news = await News.findByPk(newsId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!news) {
        throw createError('Новость не найдена', 404, 'NEWS_NOT_FOUND');
      }

      if (news.uploadedBy !== currentUserId) {
        throw createError(
          'Вы не можете обновить эту новость',
          403,
          'FORBIDDEN'
        );
      }

      const dbUpdates = Object.fromEntries(
        NEWS_FIELDS.filter((field) => Object.hasOwn(updateData, field)).map(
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

      const nextType = dbUpdates.type ?? news.type;
      const typeChanged = nextType !== news.type;

      /**
       * Возвращает следующий URL поля с учетом обновления.
       *
       * @param {string} fieldName - Имя поля
       * @returns {string|null} Следующий URL поля.
       */
      const getNextUrl = (fieldName) => {
        if (Object.hasOwn(dbUpdates, fieldName)) {
          return dbUpdates[fieldName];
        }

        return typeChanged ? null : news[fieldName];
      };

      const nextMedia = {
        type: nextType,
        newsUrl: nextType === 'text' ? null : getNextUrl('newsUrl'),
        previewUrl: nextType === 'video' ? getNextUrl('previewUrl') : null,
        thumbnailUrl: nextType === 'video' ? getNextUrl('thumbnailUrl') : null,
      };

      validateMedia({
        type: nextMedia.type,
        mediaUrl: nextMedia.newsUrl,
        previewUrl: nextMedia.previewUrl,
        thumbnailUrl: nextMedia.thumbnailUrl,
      });

      // Итоговые обновления до проверки изменений (без isEdited).
      const finalUpdates = {
        ...dbUpdates,
        newsUrl: nextMedia.newsUrl,
        previewUrl: nextMedia.previewUrl,
        thumbnailUrl: nextMedia.thumbnailUrl,
      };

      // Ставим isEdited только если что-то реально поменялось.
      // Если пост уже был отредактирован — не сбрасываем флаг.
      const hasChanges = Object.entries(finalUpdates).some(
        ([field, value]) => value !== news[field]
      );

      Object.assign(dbUpdates, finalUpdates, {
        isEdited: hasChanges || news.isEdited,
      });

      const mediaFields = ['newsUrl', 'previewUrl', 'thumbnailUrl'];

      const newTemporaryMedia = mediaFields
        .filter((fieldName) => {
          return (
            Object.hasOwn(dbUpdates, fieldName) &&
            dbUpdates[fieldName] &&
            dbUpdates[fieldName] !== news[fieldName]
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

      const updatedNews = await news.update(dbUpdates, {
        validate: true,
        transaction,
      });

      const updatedNewsWithAuthor = await News.findByPk(updatedNews.id, {
        attributes: {
          exclude: ['externalUrl', 'externalId', 'archivedAt', 'origin'],
        },
        include: [
          {
            model: User,
            as: 'uploader',
            attributes: ['id', 'name', 'avatarUrl'],
          },
        ],
        transaction,
      });

      return { news: updatedNewsWithAuthor.toJSON() };
    });
  },

  /**
   * Увеличивает счетчик просмотров новости.
   *
   * @param {number} newsId - Идентификатор новости
   * @returns {Promise<Object>} { success, viewsCount }.
   */
  async incrementViewsCount(newsId) {
    await News.increment('viewsCount', {
      by: 1,
      where: { id: newsId },
    });

    return { success: true };
  },

  /**
   * Удаляет новость владельца.
   *
   * @param {number} newsId - Идентификатор новости
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<Object>} { message, newsId }.
   */
  async deleteNews(newsId, currentUserId) {
    const news = await News.findOne({
      where: { id: newsId, uploadedBy: currentUserId },
    });

    if (!news) {
      throw createError(
        'Новость не найдено или нет прав на удаление',
        404,
        'NEWS_NOT_FOUND_OR_FORBIDDEN'
      );
    }
    const result = await deleteEntityWithRelations({
      entity: news,
      targetType: 'News',
    });

    return {
      message: 'Новость успешно удалена',
      newsId,
      deleted: result.deleted,
    };
  },

  /**
   * Архивирует новости старше срока хранения.
   *
   * @returns {Promise<number>} Количество архивированных новостей.
   */
  async archiveOldNews() {
    const cutoffDate = new Date(
      Date.now() - NEWS_RETENTION_DAYS * 24 * 60 * 60 * 1000
    );

    const [archivedCount] = await News.update(
      {
        archivedAt: new Date(),
      },
      {
        where: {
          archivedAt: null,
          createdAt: {
            [Op.lte]: cutoffDate,
          },
        },
      }
    );

    console.log(
      '[NewsService] Архивированно новостей:',
      archivedCount,
      'Дата архивации:',
      cutoffDate.toISOString()
    );

    return archivedCount;
  },
};

module.exports = newsService;
