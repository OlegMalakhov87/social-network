const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');

const { sequelize } = require('../../db/models');
const mediaAccessService = require('../../src/services/mediaAccessService');
const {
  mediaAccessMiddleware,
} = require('../../src/middleware/auth/mediaAccessMiddleware');

/**
 * Запускает мидлвару и возвращает результат вызова next().
 *
 * @param {Partial<import('express').Request>} reqOverrides - Переопределения по умолчанию
 * @returns {Promise<{ error: unknown, nextCalled: boolean }>} - Результат вызова next()
 */
const runMiddleware = async (reqOverrides = {}) => {
  let error;
  let nextCalled = false;

  const req = {
    baseUrl: '/uploads',
    path: '/posts/images/file.jpg',
    mediaUser: { id: 42 },
    ...reqOverrides,
  };

  await mediaAccessMiddleware(req, {}, (passedError) => {
    nextCalled = true;
    error = passedError;
  });

  return { error, nextCalled };
};

after(async () => {
  await sequelize.close();
});

test('Корректный URL и разрешённый доступ: вызывается next() без ошибки', async () => {
  const assertAccessMock = mock.method(
    mediaAccessService,
    'assertMediaAccess',
    async () => {}
  );

  try {
    const { error, nextCalled } = await runMiddleware({
      baseUrl: '/uploads',
      path: '/posts/images/photo.png',
      mediaUser: { id: 42 },
    });

    assert.ok(nextCalled);
    assert.equal(error, undefined);

    assert.equal(assertAccessMock.mock.callCount(), 1);
    assert.deepEqual(assertAccessMock.mock.calls[0].arguments, [
      '/uploads/posts/images/photo.png',
      42,
    ]);
  } finally {
    assertAccessMock.mock.restore();
  }
});

test('Доступ запрещён: ошибка передаётся в next(error)', async () => {
  const accessError = Object.assign(new Error('Медиафайл не найден'), {
    statusCode: 404,
    code: 'MEDIA_NOT_FOUND',
  });

  const assertAccessMock = mock.method(
    mediaAccessService,
    'assertMediaAccess',
    async () => {
      throw accessError;
    }
  );

  try {
    const { error, nextCalled } = await runMiddleware();

    assert.ok(nextCalled);
    assert.equal(error, accessError);
    assert.equal(error.statusCode, 404);
    assert.equal(error.code, 'MEDIA_NOT_FOUND');
  } finally {
    assertAccessMock.mock.restore();
  }
});

test('Некорректный путь: сервис проверки прав не вызывается', async () => {
  const assertAccessMock = mock.method(
    mediaAccessService,
    'assertMediaAccess',
    async () => {
      throw new Error('assertMediaAccess не должен вызываться');
    }
  );

  const invalidPaths = [
    '/posts/images/../secret.env',
    '/posts/images/photo%2Fsecret.jpg',
  ];

  try {
    for (const path of invalidPaths) {
      const { error, nextCalled } = await runMiddleware({ path });

      assert.ok(nextCalled);
      assert.ok(error instanceof Error);
      assert.equal(error.statusCode, 400);
      assert.equal(error.code, 'INVALID_MEDIA_URL');
    }

    assert.equal(assertAccessMock.mock.callCount(), 0);
  } finally {
    assertAccessMock.mock.restore();
  }
});

test('Сбой PostgreSQL: исходная ошибка передаётся в next(error)', async () => {
  const dbError = new Error('database unavailable');

  const assertAccessMock = mock.method(
    mediaAccessService,
    'assertMediaAccess',
    async () => {
      throw dbError;
    }
  );

  try {
    const { error, nextCalled } = await runMiddleware();

    assert.ok(nextCalled);
    assert.equal(error, dbError);
    assert.equal(error.code, undefined);
  } finally {
    assertAccessMock.mock.restore();
  }
});
