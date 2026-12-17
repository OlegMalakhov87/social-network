
const { createHmac, timingSafeEqual } = require('node:crypto');
const jwt = require('jsonwebtoken');

const MEDIA_COOKIE_NAME = 'mediaSession';
const MEDIA_COOKIE_PATH = '/uploads';

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const MEDIA_VALUE_PATTERN =
  /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.([a-f0-9]{64})$/i;

/**
 * Подписывает идентификатор серверной сессии.
 *
 * Префикс отделяет подпись медиа-сессии
 * от других применений JWT_SECRET.
 */
const signSessionId = (sessionId) =>
  createHmac('sha256', process.env.JWT_SECRET)
    .update(`media-session:v1:${sessionId}`)
    .digest('hex');

/**
 * Проверяет подлинность значения mediaSession.
 * Не проверяет существование и срок серверной сессии.
 *
 * @param {string} value - Значение cookie
 * @returns {string|null} Идентификатор сессии или null
 */
const verifyMediaSessionValue = (value) => {
  if (typeof value !== 'string') return null;

  const match = MEDIA_VALUE_PATTERN.exec(value);
  if (!match) return null;

  const [, sessionId, signature] = match;

  const actual = Buffer.from(signature, 'hex');
  const expected = Buffer.from(signSessionId(sessionId), 'hex');

  return timingSafeEqual(actual, expected) ? sessionId : null;
};

/**
 * Возвращает опции cookie медиа-сессии.
 *
 * @returns {Object} Опции cookie
 */
const getMediaCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: MEDIA_COOKIE_PATH,
});

/**
 * Устанавливает cookie по серверному JWT доступа.
 *
 * @param {import('express').Response} res - Ответ Express
 * @param {string} accessToken - Созданный сервером JWT
 * @param {number} maxAge - Оставшийся срок серверной сессии
 */
const setMediaSessionCookie = (res, accessToken, maxAge) => {
  const decoded = jwt.verify(accessToken, process.env.JWT_SECRET, {
    algorithms: ['HS256'],
  });

  if (typeof decoded.sid !== 'string' ||
      !UUID_PATTERN.test(decoded.sid)) {
    throw new Error('Некорректный идентификатор медиа-сессии');
  }

  const value = `${decoded.sid}.${signSessionId(decoded.sid)}`;

  res.cookie(MEDIA_COOKIE_NAME, value, {
    ...getMediaCookieOptions(),
    maxAge,
  });
};

/**
 * Очищает cookie медиа-сессии.
 */
const clearMediaSessionCookie = (res) => {
  res.clearCookie(MEDIA_COOKIE_NAME, getMediaCookieOptions());
};

module.exports = {
  MEDIA_COOKIE_NAME,
  MEDIA_COOKIE_PATH,
  verifyMediaSessionValue,
  setMediaSessionCookie,
  clearMediaSessionCookie,
};
