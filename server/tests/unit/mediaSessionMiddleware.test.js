const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');

const { sequelize, RefreshSession } = require('../../db/models');
const {
  mediaSessionMiddleware,
} = require('../../src/middleware/auth/mediaSessionMiddleware');
const {
  MEDIA_COOKIE_NAME,
  setMediaSessionCookie,
} = require('../../src/utils/mediaSessionCookie');

const TEST_SECRET = 'media-session-middleware-test-secret';
const originalJwtSecret = process.env.JWT_SECRET;

/**
 * Создаёт объект для отслеживания вызовов res.cookie.
 *
 * @returns {{ calls: Object, res: Object }} Объект для проверки вызовов cookie.
 */
const createCookieRecorder = () => {
  const calls = { cookie: [] };

  return {
    calls,
    res: {
      cookie(...args) {
        calls.cookie.push(args);
      },
    },
  };
};

/**
 * Формирует подписанное значение cookie через production-хелпер.
 *
 * @param {string} [sessionId]
 * @returns {{ sessionId: string, cookieValue: string }}
 */
const buildValidMediaCookie = (sessionId = randomUUID()) => {
  const accessToken = jwt.sign(
    { id: 42, sid: sessionId },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );

  const { res, calls } = createCookieRecorder();

  setMediaSessionCookie(res, accessToken, 60_000);

  const [, cookieValue] = calls.cookie[0];

  return { sessionId, cookieValue };
};

/**
 * Имитирует RefreshSession.findOne с фильтром expiresAt > now.
 *
 * @param {Map<string, { userId: number, expiresAt: Date }>} sessions
 * @returns {(options: object) => Promise<{ userId: number }|null>}
 */
const createFindOneWithExpiryFilter = (sessions) => async (options) => {
  const session = sessions.get(options.where.id);

  if (!session) {
    return null;
  }

  const minExpiresAt = options.where.expiresAt[Op.gt];

  if (!(session.expiresAt > minExpiresAt)) {
    return null;
  }

  return { userId: session.userId };
};

const assertUnauthorized = (error) => {
  assert.ok(error);
  assert.equal(error.statusCode, 401);
  assert.equal(error.code, 'UNAUTHORIZED');
};

/**
 * @param {import('express').Request} req
 * @returns {Promise<{ error: unknown, req: import('express').Request, nextCalled: boolean }>}
 */
const runMiddleware = async (req) => {
  let error;
  let nextCalled = false;

  await mediaSessionMiddleware(req, {}, (passedError) => {
    nextCalled = true;
    error = passedError;
  });

  return { error, req, nextCalled };
};

after(async () => {
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }

  await sequelize.close();
});

test('Отклоняет запрос без cookie медиа-сессии', async () => {
  process.env.JWT_SECRET = TEST_SECRET;

  const findOneMock = mock.method(RefreshSession, 'findOne', async () => {
    throw new Error('findOne не должен вызываться');
  });

  try {
    const { error, nextCalled } = await runMiddleware({ cookies: {} });

    assert.ok(nextCalled);
    assertUnauthorized(error);
    assert.equal(findOneMock.mock.callCount(), 0);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Отклоняет cookie с неверной подписью', async () => {
  process.env.JWT_SECRET = TEST_SECRET;

  const { cookieValue } = buildValidMediaCookie();
  const tampered = `${cookieValue.slice(0, -1)}${
    cookieValue.endsWith('a') ? 'b' : 'a'
  }`;

  const findOneMock = mock.method(RefreshSession, 'findOne', async () => {
    throw new Error('findOne не должен вызываться');
  });

  try {
    const { error, nextCalled } = await runMiddleware({
      cookies: { [MEDIA_COOKIE_NAME]: tampered },
    });

    assert.ok(nextCalled);
    assertUnauthorized(error);
    assert.equal(findOneMock.mock.callCount(), 0);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Отклоняет запрос, если серверная сессия не найдена', async () => {
  process.env.JWT_SECRET = TEST_SECRET;

  const { sessionId, cookieValue } = buildValidMediaCookie();

  const findOneMock = mock.method(
    RefreshSession,
    'findOne',
    createFindOneWithExpiryFilter(new Map())
  );

  try {
    const { error, nextCalled } = await runMiddleware({
      cookies: { [MEDIA_COOKIE_NAME]: cookieValue },
    });

    assert.ok(nextCalled);
    assertUnauthorized(error);
    assert.equal(findOneMock.mock.callCount(), 1);

    const [options] = findOneMock.mock.calls[0].arguments;
    assert.equal(options.where.id, sessionId);
    assert.ok(options.where.expiresAt[Op.gt] instanceof Date);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Отклоняет запрос, если серверная сессия истекла', async () => {
  process.env.JWT_SECRET = TEST_SECRET;

  const { sessionId, cookieValue } = buildValidMediaCookie();

  const sessions = new Map([
    [
      sessionId,
      {
        userId: 42,
        expiresAt: new Date(Date.now() - 60_000),
      },
    ],
  ]);

  const findOneMock = mock.method(
    RefreshSession,
    'findOne',
    createFindOneWithExpiryFilter(sessions)
  );

  try {
    const before = Date.now();

    const { error, nextCalled } = await runMiddleware({
      cookies: { [MEDIA_COOKIE_NAME]: cookieValue },
    });

    const after = Date.now();

    assert.ok(nextCalled);
    assertUnauthorized(error);
    assert.equal(findOneMock.mock.callCount(), 1);

    const [options] = findOneMock.mock.calls[0].arguments;
    const expiresAtFilter = options.where.expiresAt[Op.gt];

    assert.ok(expiresAtFilter instanceof Date);
    assert.ok(expiresAtFilter.getTime() >= before);
    assert.ok(expiresAtFilter.getTime() <= after);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Пропускает запрос при действующей серверной сессии', async () => {
  process.env.JWT_SECRET = TEST_SECRET;

  const { sessionId, cookieValue } = buildValidMediaCookie();
  const userId = 42;

  const sessions = new Map([
    [
      sessionId,
      {
        userId,
        expiresAt: new Date(Date.now() + 60 * 60_000),
      },
    ],
  ]);

  const findOneMock = mock.method(
    RefreshSession,
    'findOne',
    createFindOneWithExpiryFilter(sessions)
  );

  try {
    const req = {
      cookies: { [MEDIA_COOKIE_NAME]: cookieValue },
    };

    const { error, nextCalled } = await runMiddleware(req);

    assert.ok(nextCalled);
    assert.equal(error, undefined);
    assert.deepEqual(req.mediaUser, { id: userId });
    assert.equal(findOneMock.mock.callCount(), 1);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Передаёт ошибку базы данных без преобразования в 401', async () => {
  process.env.JWT_SECRET = TEST_SECRET;

  const { cookieValue } = buildValidMediaCookie();
  const dbError = new Error('database unavailable');

  const findOneMock = mock.method(RefreshSession, 'findOne', async () => {
    throw dbError;
  });

  try {
    const { error, nextCalled } = await runMiddleware({
      cookies: { [MEDIA_COOKIE_NAME]: cookieValue },
    });

    assert.ok(nextCalled);
    assert.equal(error, dbError);
    assert.notEqual(error.statusCode, 401);
    assert.equal(error.code, undefined);
  } finally {
    findOneMock.mock.restore();
  }
});
