const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');

const { createLimiter } = require('../../src/middleware/validation/rateLimit');
const {
  errorMiddleware,
} = require('../../src/middleware/error/errorMiddleware');

const app = express();
const { redis } = require('../../src/lib/redis');

if (process.env.NODE_ENV !== 'test') {
  throw new Error('Тесты ограничителей разрешены только в тестовом окружении');
}

app.set('trust proxy', 1);

const testPrefix = `rl:test:auth:${randomUUID()}:`;

/**
 * Создаёт тестовый ограничитель с Redis.
 *
 * @param {string} name - Название политики
 * @param {number} max - Количество допустимых запросов
 * @returns {Function} Промежуточный обработчик Express
 */
const createTestLimiter = (name, max) =>
  createLimiter({
    windowMs: 60 * 1000,
    max,
    prefix: `${testPrefix}${name}:`,
    message: 'Превышен лимит запросов',
    skip: () => false,
  });

app.get('/login', createTestLimiter('login', 2), (req, res) => {
  res.sendStatus(204);
});

app.get('/register', createTestLimiter('register', 1), (req, res) => {
  res.sendStatus(204);
});

app.get('/refresh', createTestLimiter('refresh', 1), (req, res) => {
  res.sendStatus(204);
});

app.use(errorMiddleware);

let server;
let baseUrl;

before(async () => {
  await redis.ping();

  server = app.listen(0);

  await new Promise((resolve) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
  });

  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) return reject(error);
          resolve();
        });
      });
    }
  } finally {
    redis.disconnect();
  }
});

/**
 * Отправляет запрос с тестовым адресом клиента.
 *
 * @param {string} path - Маршрут
 * @param {string} ip - IP-адрес клиента
 * @returns {Promise<Response>} HTTP-ответ
 */
const request = (path, ip) =>
  fetch(`${baseUrl}${path}`, {
    headers: {
      'X-Forwarded-For': ip,
    },
  });

test('Ограничитель входа возвращает 429 после превышения лимита', async () => {
  const ip = '198.51.100.10';

  assert.equal((await request('/login', ip)).status, 204);
  assert.equal((await request('/login', ip)).status, 204);

  const response = await request('/login', ip);

  assert.equal(response.status, 429);

  const body = await response.json();

  assert.equal(body.code, 'RATE_LIMIT_EXCEEDED');
  assert.ok(response.headers.get('retry-after'));
});

test('Политики и IP-адреса имеют независимые счётчики', async () => {
  const firstIp = '198.51.100.11';
  const secondIp = '198.51.100.12';

  // Первый адрес использует отдельные лимиты.
  assert.equal((await request('/login', firstIp)).status, 204);
  assert.equal((await request('/register', firstIp)).status, 204);
  assert.equal((await request('/refresh', firstIp)).status, 204);

  // Регистрация и refresh уже исчерпали собственные лимиты.
  assert.equal((await request('/register', firstIp)).status, 429);
  assert.equal((await request('/refresh', firstIp)).status, 429);

  // Лимит входа при этом остаётся независимым.
  assert.equal((await request('/login', firstIp)).status, 204);
  assert.equal((await request('/login', firstIp)).status, 429);

  // Другой IP-адрес имеет собственный счётчик.
  assert.equal((await request('/login', secondIp)).status, 204);
});

test('Ошибка Redis блокирует запрос, восстановление разрешает его', async (t) => {
  const ip = '198.51.100.13';

  const mockedCall = t.mock.method(redis, 'call', async () => {
    throw new Error('Тестовый сбой Redis');
  });

  try {
    const response = await request('/login', ip);

    assert.equal(response.status, 500);

    const body = await response.json();

    assert.equal(body.code, 'INTERNAL_ERROR');
    assert.ok(mockedCall.mock.calls.length > 0);
  } finally {
    mockedCall.mock.restore();
  }

  const recoveredResponse = await request('/login', ip);

  assert.equal(recoveredResponse.status, 204);
});
