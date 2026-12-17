const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs/promises');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('node:crypto');

const app = require('../../src/app');
const {
  sequelize,
  User,
  RefreshSession,
  Post,
  Video,
} = require('../../db/models');
const { redis } = require('../../src/lib/redis');

const { MEDIA_ROOT } = require('../../config/mediaUploadConfig');
const { MEDIA_COOKIE_NAME } = require('../../src/utils/mediaSessionCookie');
const { destroyRecords, runCleanup } = require('../helpers/cleanup');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Интеграционные тесты разрешены только в socialnet_test');
}

let server;
let baseUrl;

before(async () => {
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
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  } finally {
    redis.disconnect();
    await sequelize.close();
  }
});

/**
 * Авторизует тестового пользователя и возвращает cookie медиа-сессии.
 *
 * @param {import('sequelize').Model} user - Тестовый пользователь
 * @param {string} password - Пароль пользователя
 * @returns {Promise<string>}
 */
const loginAndGetMediaCookie = async (user, password) => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password }),
  });

  assert.equal(response.status, 200);

  const setCookie = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${MEDIA_COOKIE_NAME}=`));

  assert.ok(setCookie, 'Ожидалась cookie медиа-сессии');

  return setCookie.split(';', 1)[0];
};

test('GET /uploads без медиа-сессии возвращает 401', async () => {
  const response = await fetch(`${baseUrl}/uploads/posts/images/example.jpg`);

  assert.equal(response.status, 401);

  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('GET /uploads разрешает доступ и отклоняет запрос после отзыва сессии', async () => {
  const id = randomUUID();
  const password = 'test-password-123';
  const avatarUrl = `/uploads/avatars/${id}.jpg`;
  const filePath = path.join(MEDIA_ROOT, 'avatars', `${id}.jpg`);
  const fileContent = Buffer.from(`test-avatar-${id}`);

  let user;

  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, fileContent);

    user = await User.create({
      name: `media-test-${id}`,
      email: `media-${id.replaceAll('-', '')}@example.com`,
      passwordHash: await bcrypt.hash(password, 4),
      avatarUrl,
    });

    const mediaCookie = await loginAndGetMediaCookie(user, password);

    const response = await fetch(`${baseUrl}${avatarUrl}`, {
      headers: {
        Cookie: mediaCookie,
      },
    });

    assert.equal(response.status, 200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), fileContent);

    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('etag'), null);
    assert.equal(response.headers.get('last-modified'), null);

    // Отзывает действующую серверную сессию пользователя.
    const revokedCount = await RefreshSession.destroy({
      where: { userId: user.id },
    });

    assert.equal(revokedCount, 1);

    // Повторяет запрос с ранее выданной cookie.
    const revokedResponse = await fetch(`${baseUrl}${avatarUrl}`, {
      headers: {
        Cookie: mediaCookie,
      },
    });

    assert.equal(revokedResponse.status, 401);

    assert.equal(
      revokedResponse.headers.get('cache-control'),
      'private, no-store'
    );
  } finally {
    await runCleanup([
      () => destroyRecords([user]),
      async () => {
        try {
          await fs.unlink(filePath);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      },
    ]);
  }
});

test('GET /uploads учитывает изменение приватности публикации', async () => {
  const id = randomUUID();
  const password = 'test-password-123';
  const mediaUrl = `/uploads/posts/images/${id}.jpg`;
  const filePath = path.join(MEDIA_ROOT, 'posts', 'images', `${id}.jpg`);
  const fileContent = Buffer.from(`private-post-${id}`);

  let owner;
  let stranger;
  let post;

  try {
    owner = await User.create({
      name: `owner-${id}`,
      email: `owner-${id.replaceAll('-', '')}@example.com`,
      passwordHash: await bcrypt.hash(password, 4),
    });

    stranger = await User.create({
      name: `stranger-${id}`,
      email: `stranger-${id.replaceAll('-', '')}@example.com`,
      passwordHash: await bcrypt.hash(password, 4),
    });

    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, fileContent);

    post = await Post.create({
      userId: owner.id,
      type: 'image',
      postUrl: mediaUrl,
      isPublic: false,
    });

    const ownerCookie = await loginAndGetMediaCookie(owner, password);
    const strangerCookie = await loginAndGetMediaCookie(stranger, password);

    const ownerResponse = await fetch(`${baseUrl}${mediaUrl}`, {
      headers: { Cookie: ownerCookie },
    });

    assert.equal(ownerResponse.status, 200);
    assert.deepEqual(
      Buffer.from(await ownerResponse.arrayBuffer()),
      fileContent
    );

    const strangerResponse = await fetch(`${baseUrl}${mediaUrl}`, {
      headers: { Cookie: strangerCookie },
    });

    assert.equal(strangerResponse.status, 404);

    const body = await strangerResponse.json();
    assert.equal(body.code, 'MEDIA_NOT_FOUND');

    assert.equal(
      strangerResponse.headers.get('cache-control'),
      'private, no-store'
    );

    // Публикация становится общедоступной.
    await post.update({ isPublic: true });

    const publicResponse = await fetch(`${baseUrl}${mediaUrl}`, {
      headers: { Cookie: strangerCookie },
    });

    assert.equal(publicResponse.status, 200);

    assert.deepEqual(
      Buffer.from(await publicResponse.arrayBuffer()),
      fileContent
    );

    // Публикация снова становится приватной.
    await post.update({ isPublic: false });

    const privateResponse = await fetch(`${baseUrl}${mediaUrl}`, {
      headers: { Cookie: strangerCookie },
    });

    assert.equal(privateResponse.status, 404);

    const privateBody = await privateResponse.json();

    assert.equal(privateBody.code, 'MEDIA_NOT_FOUND');
  } finally {
    await runCleanup([
      () => destroyRecords([post, owner, stranger]),
      async () => {
        try {
          await fs.unlink(filePath);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      },
    ]);
  }
});

test('GET и HEAD /uploads: загрузка видео, проверка доступа и обработка ошибок', async () => {
  const id = randomUUID();
  const password = 'test-password-123';

  const videoUrl = `/uploads/videos/video/${id}.mp4`;
  const filePath = path.join(MEDIA_ROOT, 'videos', 'video', `${id}.mp4`);

  const fileContent = Buffer.from(
    Array.from({ length: 4096 }, (_, index) => index % 251)
  );

  let owner;
  let video;
  let stranger;

  try {
    owner = await User.create({
      name: `video-range-${id}`,
      email: `range-${id.replaceAll('-', '')}@example.com`,
      passwordHash: await bcrypt.hash(password, 4),
    });

    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, fileContent);

    video = await Video.create({
      uploadedBy: owner.id,
      title: 'Range test video',
      duration: 45,
      size: fileContent.length,
      videoUrl,
      previewUrl: `/uploads/videos/previews/${id}.mp4`,
      thumbnailUrl: `/uploads/videos/thumbnails/${id}.jpg`,
      category: 'general',
      isPublic: false,
    });

    const mediaCookie = await loginAndGetMediaCookie(owner, password);

    const response = await fetch(`${baseUrl}${videoUrl}`, {
      headers: {
        Cookie: mediaCookie,
        Range: 'bytes=100-199',
      },
    });

    assert.equal(response.status, 206);

    assert.equal(response.headers.get('content-range'), 'bytes 100-199/4096');

    assert.equal(response.headers.get('content-length'), '100');
    assert.equal(response.headers.get('accept-ranges'), 'bytes');

    assert.equal(response.headers.get('cache-control'), 'private, no-store');

    const responseBody = Buffer.from(await response.arrayBuffer());

    assert.deepEqual(responseBody, fileContent.subarray(100, 200));

    // HEAD возвращает метаданные доступного видео без содержимого.
    const headResponse = await fetch(`${baseUrl}${videoUrl}`, {
      method: 'HEAD',
      headers: {
        Cookie: mediaCookie,
      },
    });

    assert.equal(headResponse.status, 200);

    assert.equal(
      headResponse.headers.get('content-length'),
      String(fileContent.length)
    );

    assert.equal(headResponse.headers.get('accept-ranges'), 'bytes');

    assert.equal(
      headResponse.headers.get('cache-control'),
      'private, no-store'
    );

    const headBody = await headResponse.arrayBuffer();

    assert.equal(headBody.byteLength, 0);

    // HEAD без медиа-сессии не раскрывает метаданные файла.
    const unauthorizedHeadResponse = await fetch(`${baseUrl}${videoUrl}`, {
      method: 'HEAD',
    });

    assert.equal(unauthorizedHeadResponse.status, 401);

    assert.equal(
      unauthorizedHeadResponse.headers.get('cache-control'),
      'private, no-store'
    );

    // Запрос без медиа-сессии не должен возвращать содержимое видео.
    const unauthorizedResponse = await fetch(`${baseUrl}${videoUrl}`, {
      headers: {
        Range: 'bytes=100-199',
      },
    });

    assert.equal(unauthorizedResponse.status, 401);

    assert.equal(unauthorizedResponse.headers.get('content-range'), null);

    assert.equal(
      unauthorizedResponse.headers.get('cache-control'),
      'private, no-store'
    );

    stranger = await User.create({
      name: `stranger-${id}`,
      email: `stranger-${id.replaceAll('-', '')}@example.com`,
      passwordHash: await bcrypt.hash(password, 4),
    });

    const strangerCookie = await loginAndGetMediaCookie(stranger, password);

    const forbiddenResponse = await fetch(`${baseUrl}${videoUrl}`, {
      headers: {
        Cookie: strangerCookie,
        Range: 'bytes=100-199',
      },
    });

    assert.equal(forbiddenResponse.status, 404);

    const body = await forbiddenResponse.json();

    assert.equal(body.code, 'MEDIA_NOT_FOUND');

    assert.equal(forbiddenResponse.headers.get('content-range'), null);

    // Отклоняет запрос диапазона за пределами файла.
    const invalidRangeResponse = await fetch(`${baseUrl}${videoUrl}`, {
      headers: {
        Cookie: mediaCookie,
        Range: 'bytes=4096-',
      },
    });

    assert.equal(invalidRangeResponse.status, 416);

    assert.equal(
      invalidRangeResponse.headers.get('cache-control'),
      'private, no-store'
    );

    // Удаляет физический файл, сохраняя запись о видео в базе.
    await fs.unlink(filePath);

    // Проверяет запрос владельца к отсутствующему файлу.
    const missingFileResponse = await fetch(`${baseUrl}${videoUrl}`, {
      headers: {
        Cookie: mediaCookie,
      },
    });

    assert.equal(missingFileResponse.status, 404);

    assert.equal(
      missingFileResponse.headers.get('cache-control'),
      'private, no-store'
    );

    assert.equal(missingFileResponse.headers.get('content-range'), null);
  } finally {
    await runCleanup([
      () => destroyRecords([video, owner, stranger]),
      async () => {
        try {
          await fs.unlink(filePath);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      },
    ]);
  }
});
