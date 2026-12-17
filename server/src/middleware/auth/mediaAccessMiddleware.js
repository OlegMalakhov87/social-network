const mediaAccessService = require('../../services/mediaAccessService');
const { fromPublicUrl } = require('../../utils/fromPublicUrl');

/**
 * Проверяет право пользователя на получение медиафайла.
 *
 * @param {import('express').Request} req - HTTP-запрос
 * @param {import('express').Response} res - HTTP-ответ
 * @param {import('express').NextFunction} next - Следующий обработчик
 * @returns {Promise<void>}
 */
const mediaAccessMiddleware = async (req, res, next) => {
  try {
    const mediaUrl = `${req.baseUrl}${req.path}`;

    // Проверяет, что URL не содержит недопустимых сегментов пути.
    fromPublicUrl(mediaUrl);

    await mediaAccessService.assertMediaAccess(mediaUrl, req.mediaUser.id);

    next();
  } catch (error) {
    next(error);
  }
};

module.exports = { mediaAccessMiddleware };
