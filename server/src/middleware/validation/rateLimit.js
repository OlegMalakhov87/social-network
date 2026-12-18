const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');

const { redis } = require('../../lib/redis');

/**
 * Возвращает true, если приложение работает в тестовом режиме.
 * В тестах rate-limit отключён, чтобы не мешать другим тестам:
 * все запросы идут с 127.0.0.1, и лимит сработал бы после первых
 * нескольких тестов, ломая остальные.
 *
 * @returns {boolean} Признак тестового режима.
 */
const isTest = () => process.env.NODE_ENV === 'test';

/**
 * Создаёт ограничитель запросов с хранением счётчиков в Redis.
 *
 * @param {Object} options - Параметры ограничителя
 * @param {number} options.windowMs - Окно в миллисекундах
 * @param {number} options.max - Максимум запросов в окне
 * @param {string} options.message - Текст ошибки для клиента
 * @param {string} options.prefix - Префикс ключей Redis (отдельная политика на лимитер)
 * @param {Function} [options.skip=isTest] - Определяет, нужно ли пропускать ограничение в тестах
 * @returns {Function} Промежуточный обработчик Express
 */
const createLimiter = ({ windowMs, max, message, prefix, skip = isTest }) =>
  rateLimit({
    windowMs,
    max,
    // Возвращает заголовки RateLimit-* в ответе — клиент знает,
    // сколько попыток осталось и когда можно повторить.
    standardHeaders: true,
    // Отключает устаревшие X-RateLimit-* заголовки.
    legacyHeaders: false,
    // В тестах отключён — иначе лимит сломает остальные тесты.
    skip,
    store: new RedisStore({
      sendCommand: (command, ...args) => redis.call(command, ...args),
      prefix,
    }),
    message: {
      error: message,
      code: 'RATE_LIMIT_EXCEEDED',
    },
  });

// Логин: защита от брутфорса пароля.
// 10 попыток за 15 минут.
const loginLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  prefix: 'rl:auth:login:',
  message: 'Слишком много попыток входа. Попробуйте через 15 минут.',
});

// Регистрация: защита от спам-создания аккаунтов.
// 5 попыток за час.
const registerLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  prefix: 'rl:auth:register:',
  message: 'Слишком много попыток регистрации. Попробуйте через час.',
});

// Refresh: защита от циклов и DoS.
// Обычно refresh вызывается раз в 15 минут — 60 в минуту огромный запас.
const refreshLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 60,
  prefix: 'rl:auth:refresh:',
  message: 'Слишком много запросов обновления токена.',
});

module.exports = {
  createLimiter,
  loginLimiter,
  registerLimiter,
  refreshLimiter,
};
