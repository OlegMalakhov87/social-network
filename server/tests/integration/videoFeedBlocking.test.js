const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const { sequelize, User, Video, Friend } = require('../../db/models');
const videoService = require('../../src/services/videoService');
const { destroyRecords } = require('../helpers/cleanup');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Требуется тестовая БД socialnet_test');
}

after(async () => {
  await sequelize.close();
});

const createUser = async (name) =>
  User.create({
    name: `${name}-${randomUUID()}`,
    email: `${randomUUID()}@example.com`,
    passwordHash: await bcrypt.hash('test-password', 4),
  });

const createVideo = async (userId, title) => {
  const id = randomUUID();

  return Video.create({
    uploadedBy: userId,
    title,
    duration: 45,
    size: 4096,
    videoUrl: `/uploads/videos/video/${id}.mp4`,
    previewUrl: `/uploads/videos/previews/${id}.mp4`,
    thumbnailUrl: `/uploads/videos/thumbnails/${id}.jpg`,
    category: 'general',
    isPublic: true,
  });
};

test('Лента видео исключает авторов с блокировкой в обоих направлениях', async () => {
  let viewer;
  let authorA;
  let authorB;

  try {
    viewer = await createUser('viewer');
    authorA = await createUser('author-a');
    authorB = await createUser('author-b');

    const searchTerm = `feed-${randomUUID()}`;

    const ownVideo = await createVideo(viewer.id, `${searchTerm} own`);
    await createVideo(authorA.id, `${searchTerm} A`);
    await createVideo(authorB.id, `${searchTerm} B`);

    const query = {
      currentUserId: viewer.id,
      page: 1,
      limit: 10,
      q: searchTerm,
    };

    const before = await videoService.getVideos(query);

    assert.equal(before.pagination.totalVideos, 3);

    // Текущий пользователь заблокировал автора A.
    await Friend.create({
      userId: viewer.id,
      friendId: authorA.id,
      status: 'blocked',
    });

    // Автор B заблокировал текущего пользователя.
    await Friend.create({
      userId: authorB.id,
      friendId: viewer.id,
      status: 'blocked',
    });

    const result = await videoService.getVideos(query);

    assert.deepEqual(
      result.videos.map((video) => video.id),
      [ownVideo.id]
    );

    assert.equal(result.pagination.totalVideos, 1);
    assert.equal(result.pagination.totalPages, 1);
    assert.equal(result.pagination.hasMore, false);
  } finally {
    await destroyRecords([viewer, authorA, authorB]);
  }
});
