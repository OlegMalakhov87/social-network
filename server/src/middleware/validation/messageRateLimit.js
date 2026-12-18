const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');

const { redis } = require('../../lib/redis');

const WINDOW_MS = 60 * 1000;

/**
 * Создаёт ограничитель отправки сообщений с хранением счётчиков в Redis.
 *
 * @param {Object} options - Параметры ограничителя
 * @param {number} options.limit - Количество допустимых запросов
 * @param {string} options.identifier - Название политики
 * @param {string} options.prefix - Префикс ключей Redis
 * @param {Function} options.keyGenerator - Формирует ключ пользователя
 * @param {string} options.message - Сообщение при превышении лимита
 * @returns {Function} Промежуточный обработчик Express
 */
const createMessageLimiter = ({
  limit,
  identifier,
  prefix,
  keyGenerator,
  message,
}) =>
  rateLimit({
    windowMs: WINDOW_MS,
    limit,
    identifier,
    keyGenerator,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store: new RedisStore({
      sendCommand: (command, ...args) => redis.call(command, ...args),
      prefix,
    }),
    message: {
      error: message,
      code: 'RATE_LIMIT_EXCEEDED',
    },
  });

// Ограничивает общее количество сообщений одного отправителя.
const messageSenderLimiter = createMessageLimiter({
  limit: 60,
  identifier: 'message-sender',
  prefix: 'rl:messages:sender:',
  keyGenerator: (req) => String(req.user.id),
  message: 'Слишком много сообщений. Попробуйте позже.',
});

// Ограничивает отправку сообщений конкретному получателю.
const messagePairLimiter = createMessageLimiter({
  limit: 20,
  identifier: 'message-pair',
  prefix: 'rl:messages:pair:',
  keyGenerator: (req) => `${req.user.id}:${req.body.receiverId}`,
  message: 'Слишком много сообщений одному получателю. Попробуйте позже.',
});

module.exports = {
  messageSenderLimiter,
  messagePairLimiter,
};
