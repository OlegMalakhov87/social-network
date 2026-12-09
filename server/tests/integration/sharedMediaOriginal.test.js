const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = require('../../src/app');
const { redis } = require('../../src/lib/redis');
const refreshSessionService = require('../../src/services/refreshSessionService');

const { sequelize, User, Friend, Video, Music } = require('../../db/models');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Требуется тестовая БД socialnet_test');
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

const createUser = async (name) => {
  const id = randomUUID();

  return User.create({
    name: `${name}-${id}`,
    email: `${id}@example.com`,
    passwordHash: await bcrypt.hash('test-password', 4),
  });
};

const signToken = async (user) => {
  const { sessionId } = await refreshSessionService.create(user.id);

  return jwt.sign({ id: user.id, sid: sessionId }, process.env.JWT_SECRET, {
    expiresIn: '15m',
  });
};

test('Оригинальные видео и треки доступны только пользователям с правами', async () => {
  let owner;
  let friend;
  let outsider;
  let friendship;
  let video;
  let track;

  try {
    owner = await createUser('media-owner');
    friend = await createUser('media-friend');
    outsider = await createUser('media-outsider');

    friendship = await Friend.create({
      userId: owner.id,
      friendId: friend.id,
      status: 'accepted',
    });

    video = await Video.create({
      uploadedBy: owner.id,
      title: 'Приватное видео',
      duration: 45,
      size: 4096,
      videoUrl: '/uploads/test-video.mp4',
      thumbnailUrl: '/uploads/test-thumbnail.jpg',
      previewUrl: '/uploads/test-preview.mp4',
      category: 'general',
      isPublic: false,
    });

    track = await Music.create({
      uploadedBy: owner.id,
      title: 'Приватный трек',
      artist: 'Исполнитель',
      duration: 120,
      size: 4096,
      audioUrl: '/uploads/test-track.mp3',
      category: 'general',
      isPublic: false,
    });

    const tokens = {
      owner: await signToken(owner),
      friend: await signToken(friend),
      outsider: await signToken(outsider),
    };

    const entities = [
      { path: 'videos', key: 'video', record: video },
      { path: 'music', key: 'track', record: track },
    ];

    for (const entity of entities) {
      const url = `${baseUrl}/api/${entity.path}/${entity.record.id}/shared`;

      for (const role of ['owner', 'friend', 'outsider']) {
        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${tokens[role]}`,
          },
        });

        const expectedStatus = role === 'outsider' ? 404 : 200;

        assert.equal(response.status, expectedStatus, `${entity.key}: ${role}`);

        const body = await response.json();

        if (expectedStatus === 200) {
          const result = body[entity.key];

          assert.equal(result.id, entity.record.id);

          assert.equal(typeof result.likesCount, 'number');
          assert.equal(typeof result.commentsCount, 'number');
          assert.equal(typeof result.isLiked, 'boolean');
        } else {
          assert.equal(body.code, 'ENTITY_NOT_FOUND');
        }
      }

      // После публикации материал виден постороннему.
      await entity.record.update({ isPublic: true });

      const publicResponse = await fetch(url, {
        headers: {
          Authorization: `Bearer ${tokens.outsider}`,
        },
      });

      assert.equal(publicResponse.status, 200);

      // После удаления оригинал недоступен.
      await entity.record.destroy();

      const deletedResponse = await fetch(url, {
        headers: {
          Authorization: `Bearer ${tokens.owner}`,
        },
      });

      assert.equal(deletedResponse.status, 404);
    }
  } finally {
    if (track) {
      await Music.destroy({ where: { id: track.id } });
    }

    if (video) {
      await Video.destroy({ where: { id: video.id } });
    }

    if (friendship) await friendship.destroy();

    await outsider?.destroy();
    await friend?.destroy();
    await owner?.destroy();
  }
});
