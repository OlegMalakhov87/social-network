const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const { sequelize, User, Music, Friend } = require('../../db/models');
const musicService = require('../../src/services/musicService');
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

const createTrack = async (userId, title) =>
  Music.create({
    uploadedBy: userId,
    title,
    artist: 'Test Artist',
    duration: 120,
    size: 4096,
    audioUrl: `/uploads/music/tracks/${randomUUID()}.mp3`,
    coverUrl: null,
    category: 'other',
    isPublic: true,
  });

test('Музыкальная лента исключает заблокированных авторов до пагинации', async () => {
  let viewer;
  let authorA;
  let authorB;

  try {
    viewer = await createUser('viewer');
    authorA = await createUser('author-a');
    authorB = await createUser('author-b');

    const searchTerm = `feed-${randomUUID()}`;

    const ownTrack = await createTrack(viewer.id, `${searchTerm} own`);

    await createTrack(authorA.id, `${searchTerm} A`);
    await createTrack(authorB.id, `${searchTerm} B`);

    const query = {
      currentUserId: viewer.id,
      page: 1,
      limit: 2,
      q: searchTerm,
    };

    // До блокировки доступны три трека.
    const before = await musicService.getMusic(query);

    assert.equal(before.pagination.totalTracks, 3);
    assert.equal(before.tracks.length, 2);
    assert.equal(before.pagination.hasMore, true);

    // Исходящая блокировка.
    await Friend.create({
      userId: viewer.id,
      friendId: authorA.id,
      status: 'blocked',
    });

    // Входящая блокировка.
    await Friend.create({
      userId: authorB.id,
      friendId: viewer.id,
      status: 'blocked',
    });

    const result = await musicService.getMusic(query);

    assert.deepEqual(
      result.tracks.map((track) => track.id),
      [ownTrack.id]
    );

    assert.equal(result.pagination.totalTracks, 1);
    assert.equal(result.pagination.totalPages, 1);
    assert.equal(result.pagination.hasMore, false);
  } finally {
    await destroyRecords([viewer, authorA, authorB]);
  }
});
