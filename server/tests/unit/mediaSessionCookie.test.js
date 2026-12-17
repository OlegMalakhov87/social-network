const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');

const {
  MEDIA_COOKIE_NAME,
  MEDIA_COOKIE_PATH,
  setMediaSessionCookie,
  verifyMediaSessionValue,
  clearMediaSessionCookie,
} = require('../../src/utils/mediaSessionCookie');

const createResponse = () => {
  const calls = { cookie: [], clearCookie: [] };

  return {
    calls,
    res: {
      cookie(...args) {
        calls.cookie.push(args);
      },
      clearCookie(...args) {
        calls.clearCookie.push(args);
      },
    },
  };
};

test('Медиа-cookie подписана и защищена', () => {
  const previousSecret = process.env.JWT_SECRET;

  process.env.JWT_SECRET = 'media-cookie-test-secret';

  try {
    const sessionId = randomUUID();
    const token = jwt.sign({ id: 42, sid: sessionId }, process.env.JWT_SECRET, {
      expiresIn: '15m',
    });

    const { res, calls } = createResponse();

    setMediaSessionCookie(res, token, 60_000);

    assert.equal(calls.cookie.length, 1);

    const [name, value, options] = calls.cookie[0];

    assert.equal(name, MEDIA_COOKIE_NAME);
    assert.equal(options.path, MEDIA_COOKIE_PATH);
    assert.equal(options.httpOnly, true);
    assert.equal(options.sameSite, 'lax');
    assert.equal(options.maxAge, 60_000);

    assert.equal(options.secure, process.env.NODE_ENV === 'production');

    assert.equal(verifyMediaSessionValue(value), sessionId);

    // Изменённая подпись должна быть отклонена.
    const tampered = `${value.slice(0, -1)}${value.endsWith('a') ? 'b' : 'a'}`;

    assert.equal(verifyMediaSessionValue(tampered), null);
    assert.equal(verifyMediaSessionValue('invalid'), null);

    clearMediaSessionCookie(res);

    assert.equal(calls.clearCookie.length, 1);

    const [clearedName, clearOptions] = calls.clearCookie[0];

    assert.equal(clearedName, MEDIA_COOKIE_NAME);
    assert.equal(clearOptions.path, MEDIA_COOKIE_PATH);
    assert.equal(clearOptions.httpOnly, true);
    assert.equal(clearOptions.sameSite, 'lax');
    assert.equal(clearOptions.secure, process.env.NODE_ENV === 'production');
  } finally {
    if (previousSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousSecret;
    }
  }
});
