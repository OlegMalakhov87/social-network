const { Op } = require('sequelize');

const { RefreshSession } = require('../../../db/models');

const {
  verifyMediaSessionValue,
  MEDIA_COOKIE_NAME,
} = require('../../utils/mediaSessionCookie');
const { createError } = require('../../utils/createError');

/**
 * Проверяет медиа-сессию.
 *
 * @param {import('express').Request} req - Запрос Express
 * @param {import('express').Response} res - Ответ Express
 * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
 * @returns {Promise<void>} Завершает операцию.
 */
const mediaSessionMiddleware = async (req, res, next) => {
  try {
    const mediaSessionCookie = req.cookies?.[MEDIA_COOKIE_NAME];

    if (!mediaSessionCookie) {
      throw createError('Не авторизован', 401, 'UNAUTHORIZED');
    }

    const sessionId = verifyMediaSessionValue(mediaSessionCookie);

    if (!sessionId) {
      throw createError('Не авторизован', 401, 'UNAUTHORIZED');
    }

    const session = await RefreshSession.findOne({
      where: {
        id: sessionId,
        expiresAt: {
          [Op.gt]: new Date(),
        },
      },
      attributes: ['userId'],
    });

    if (!session) {
      throw createError('Не авторизован', 401, 'UNAUTHORIZED');
    }

    req.mediaUser = { id: session.userId };

    next();
  } catch (error) {
    next(error);
  }
};

module.exports = { mediaSessionMiddleware };
