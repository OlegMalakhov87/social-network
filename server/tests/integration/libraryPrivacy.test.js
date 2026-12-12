const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');

const app = require('../../src/app');
const { redis } = require('../../src/lib/redis');
const refreshSessionService = require('../../src/services/refreshSessionService');
const {
  sequelize,
  User,
  Music,
  Video,
  UserMusicLibrary,
  UserVideoLibrary,
  Friend,
} = require('../../db/models');
const { destroyRecords } = require('../../tests/helpers/cleanup');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Интеграционные тесты разрешены только в socialnet_test');
}

const createTestEmail = () =>
  `test-${randomUUID().replaceAll('-', '')}@example.com`;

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
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
  } finally {
    redis.disconnect();
    await sequelize.close();
  }
});

const createUser = async (name) =>
  User.create({
    name: `${name}-${randomUUID()}`,
    email: createTestEmail(),
    passwordHash: await bcrypt.hash('test-password', 4),
  });

const signToken = async (user) => {
  const { sessionId } = await refreshSessionService.create(user.id);
  return jwt.sign({ id: user.id, sid: sessionId }, process.env.JWT_SECRET, {
    expiresIn: '15m',
  });
};

test('POST /usermusiclibrary/:trackId/add → 404 для чужого приватного трека', async () => {
  let owner;
  let stranger;
  let token;
  let track;

  try {
    owner = await createUser('owner');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    track = await Music.create({
      uploadedBy: owner.id,
      title: 'private track',
      artist: 'artist',
      duration: 60,
      size: 2048,
      audioUrl: '/uploads/music/tracks/test.mp3',
      coverUrl: null,
      category: 'other',
      isPublic: false,
      playsCount: 0,
    });

    const response = await fetch(
      `${baseUrl}/api/usermusiclibrary/${track.id}/add`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ trackId: track.id }),
      }
    );
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.code, 'ENTITY_NOT_FOUND');
  } finally {
    await destroyRecords([track, owner, stranger]);
  }
});

test('POST /usermusiclibrary/:trackId/add → 201 для публичного трека', async () => {
  let owner;
  let stranger;
  let token;
  let track;

  try {
    owner = await createUser('owner');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    track = await Music.create({
      uploadedBy: owner.id,
      title: 'public track',
      artist: 'artist',
      duration: 60,
      size: 2048,
      audioUrl: '/uploads/music/tracks/test.mp3',
      coverUrl: null,
      category: 'other',
      isPublic: true,
      playsCount: 0,
    });

    const response = await fetch(
      `${baseUrl}/api/usermusiclibrary/${track.id}/add`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ trackId: track.id }),
      }
    );
    assert.equal(
      response.status,
      201,
      `Ожидалось 201, получено ${response.status}: ${JSON.stringify(await response.json())}`
    );
  } finally {
    await destroyRecords([track, owner, stranger]);
  }
});

test('POST /uservideolibrary/:videoId/add  → 404 для чужого приватного видео', async () => {
  let owner;
  let stranger;
  let token;
  let video;

  try {
    owner = await createUser('owner');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    video = await Video.create({
      uploadedBy: owner.id,
      title: 'test video',
      duration: 60,
      size: 2048,
      videoUrl: '/uploads/videos/video/test.mp4',
      thumbnailUrl: '/uploads/videos/thumbnails/test.jpg',
      previewUrl: '/uploads/videos/previews/test.mp4',
      category: 'other',
      isPublic: false,
      viewsCount: 0,
    });

    const response = await fetch(
      `${baseUrl}/api/uservideolibrary/${video.id}/add`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ videoId: video.id }),
      }
    );
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.code, 'ENTITY_NOT_FOUND');
  } finally {
    await destroyRecords([video, owner, stranger]);
  }
});

test('POST /uservideolibrary/:videoId/add → 201 для публичного видео', async () => {
  let owner;
  let stranger;
  let token;
  let video;

  try {
    owner = await createUser('owner');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    video = await Video.create({
      uploadedBy: owner.id,
      title: 'test video',
      duration: 60,
      size: 2048,
      videoUrl: '/uploads/videos/video/test.mp4',
      thumbnailUrl: '/uploads/videos/thumbnails/test.jpg',
      previewUrl: '/uploads/videos/previews/test.mp4',
      category: 'other',
      isPublic: true,
      viewsCount: 0,
    });

    const response = await fetch(
      `${baseUrl}/api/uservideolibrary/${video.id}/add`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ videoId: video.id }),
      }
    );
    assert.equal(
      response.status,
      201,
      `Ожидалось 201, получено ${response.status}: ${JSON.stringify(await response.json())}`
    );
  } finally {
    await destroyRecords([video, owner, stranger]);
  }
});

test('Чужая музыкальная библиотека учитывает права авторов и блокировки', async () => {
  let a;
  let b;
  let c;

  try {
    a = await createUser('viewer');
    b = await createUser('library-owner');
    c = await createUser('track-author');

    const token = await signToken(a);

    const publicTrack = await Music.create({
      uploadedBy: b.id,
      title: 'Публичный трек B',
      artist: 'Test Artist',
      duration: 120,
      size: 4096,
      audioUrl: `/uploads/music/tracks/${randomUUID()}.mp3`,
      category: 'other',
      isPublic: true,
    });

    const privateTrack = await Music.create({
      uploadedBy: c.id,
      title: 'Приватный трек C',
      artist: 'Test Artist',
      duration: 120,
      size: 4096,
      audioUrl: `/uploads/music/tracks/${randomUUID()}.mp3`,
      category: 'other',
      isPublic: false,
    });

    await UserMusicLibrary.bulkCreate([
      { userId: b.id, trackId: publicTrack.id },
      { userId: b.id, trackId: privateTrack.id },
    ]);

    // A дружит с владельцем библиотеки B.
    await Friend.create({
      userId: a.id,
      friendId: b.id,
      status: 'accepted',
    });

    const getLibrary = async () => {
      const response = await fetch(
        `${baseUrl}/api/usermusiclibrary/${b.id}?page=1&limit=10`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      return {
        status: response.status,
        body: await response.json(),
      };
    };

    // Дружба с B не открывает приватный трек C.
    let result = await getLibrary();

    assert.equal(result.status, 200);
    assert.deepEqual(
      result.body.tracks.map((track) => track.id),
      [publicTrack.id]
    );
    assert.equal(result.body.pagination.totalTracks, 1);

    // Теперь A также дружит с автором C.
    const relationAC = await Friend.create({
      userId: a.id,
      friendId: c.id,
      status: 'accepted',
    });

    result = await getLibrary();

    assert.equal(result.status, 200);
    assert.deepEqual(
      new Set(result.body.tracks.map((track) => track.id)),
      new Set([publicTrack.id, privateTrack.id])
    );
    assert.equal(result.body.pagination.totalTracks, 2);

    // Блокировка C снова закрывает доступ к его треку.
    await relationAC.update({ status: 'blocked' });

    result = await getLibrary();

    assert.equal(result.status, 200);
    assert.deepEqual(
      result.body.tracks.map((track) => track.id),
      [publicTrack.id]
    );

    // Обратная блокировка B запрещает просмотр всей библиотеки.
    await Friend.create({
      userId: b.id,
      friendId: a.id,
      status: 'blocked',
    });

    result = await getLibrary();

    assert.equal(result.status, 404);
    assert.equal(result.body.code, 'USER_NOT_FOUND');
  } finally {
    await destroyRecords([a, b, c]);
  }
});

test('Чужая видеобиблиотека учитывает права авторов и блокировки', async () => {
  let a;
  let b;
  let c;

  try {
    a = await createUser('video-viewer');
    b = await createUser('video-library-owner');
    c = await createUser('video-author');

    const token = await signToken(a);

    const createVideo = (uploadedBy, title, isPublic) =>
      Video.create({
        uploadedBy,
        title,
        duration: 45,
        size: 4096,
        videoUrl: `/uploads/videos/video/${randomUUID()}.mp4`,
        thumbnailUrl: `/uploads/videos/thumbnails/${randomUUID()}.jpg`,
        previewUrl: `/uploads/videos/previews/${randomUUID()}.mp4`,
        category: 'general',
        isPublic,
        viewsCount: 0,
      });

    const publicB = await createVideo(b.id, 'Видео B', true);
    const publicC = await createVideo(c.id, 'Публичное видео C', true);
    const privateC = await createVideo(c.id, 'Приватное видео C', false);

    await UserVideoLibrary.bulkCreate([
      { userId: b.id, videoId: publicB.id },
      { userId: b.id, videoId: publicC.id },
      { userId: b.id, videoId: privateC.id },
    ]);

    // A дружит с владельцем библиотеки B.
    await Friend.create({
      userId: a.id,
      friendId: b.id,
      status: 'accepted',
    });

    const getLibrary = async () => {
      const response = await fetch(
        `${baseUrl}/api/uservideolibrary/${b.id}?page=1&limit=10`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      return {
        status: response.status,
        body: await response.json(),
      };
    };

    // Доступны публичные видео B и C, но не приватное C.
    let result = await getLibrary();

    assert.equal(result.status, 200);
    assert.deepEqual(
      new Set(result.body.videos.map((video) => video.id)),
      new Set([publicB.id, publicC.id])
    );
    assert.equal(result.body.pagination.totalVideos, 2);

    // Дружба с C открывает его приватное видео.
    const relationAC = await Friend.create({
      userId: a.id,
      friendId: c.id,
      status: 'accepted',
    });

    result = await getLibrary();

    assert.equal(result.status, 200);
    assert.equal(result.body.pagination.totalVideos, 3);

    // Блокировка C скрывает даже его публичное видео.
    await relationAC.update({ status: 'blocked' });

    result = await getLibrary();

    assert.equal(result.status, 200);
    assert.deepEqual(
      result.body.videos.map((video) => video.id),
      [publicB.id]
    );
    assert.equal(result.body.pagination.totalVideos, 1);

    // Блокировка владельца библиотеки запрещает весь запрос.
    await Friend.create({
      userId: b.id,
      friendId: a.id,
      status: 'blocked',
    });

    result = await getLibrary();

    assert.equal(result.status, 404);
    assert.equal(result.body.code, 'USER_NOT_FOUND');
  } finally {
    await destroyRecords([a, b, c]);
  }
});

test('Собственная музыкальная библиотека учитывает изменение прав доступа', async () => {
  let owner;
  let author;

  try {
    owner = await createUser('my-library-owner');
    author = await createUser('foreign-track-author');

    const token = await signToken(owner);

    const createTrack = (uploadedBy, title, isPublic) =>
      Music.create({
        uploadedBy,
        title,
        artist: 'Test Artist',
        duration: 120,
        size: 4096,
        audioUrl: `/uploads/music/tracks/${randomUUID()}.mp3`,
        category: 'other',
        isPublic,
      });

    const ownTrack = await createTrack(
      owner.id,
      'Собственный приватный трек',
      false
    );

    const foreignTrack = await createTrack(
      author.id,
      'Сохранённый чужой трек',
      true
    );

    await UserMusicLibrary.bulkCreate([
      { userId: owner.id, trackId: ownTrack.id },
      { userId: owner.id, trackId: foreignTrack.id },
    ]);

    const getLibrary = async () => {
      const response = await fetch(
        `${baseUrl}/api/usermusiclibrary/?page=1&limit=10`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      assert.equal(response.status, 200);
      return response.json();
    };

    // Сначала оба трека доступны.
    let result = await getLibrary();

    assert.deepEqual(
      new Set(result.tracks.map((track) => track.id)),
      new Set([ownTrack.id, foreignTrack.id])
    );
    assert.equal(result.pagination.totalTracks, 2);

    // Автор делает чужой трек приватным.
    await foreignTrack.update({ isPublic: false });

    result = await getLibrary();

    assert.deepEqual(
      result.tracks.map((track) => track.id),
      [ownTrack.id]
    );
    assert.equal(result.pagination.totalTracks, 1);

    // Запись библиотеки сохраняется.
    assert.equal(
      await UserMusicLibrary.count({
        where: { userId: owner.id },
      }),
      2
    );

    // Дружба с автором возвращает доступ.
    await Friend.create({
      userId: owner.id,
      friendId: author.id,
      status: 'accepted',
    });

    result = await getLibrary();
    assert.equal(result.pagination.totalTracks, 2);

    // Блокировка запрещает доступ даже к публичному треку.
    await Friend.create({
      userId: author.id,
      friendId: owner.id,
      status: 'blocked',
    });

    await foreignTrack.update({ isPublic: true });

    result = await getLibrary();

    assert.deepEqual(
      result.tracks.map((track) => track.id),
      [ownTrack.id]
    );
    assert.equal(result.pagination.totalTracks, 1);
  } finally {
    await destroyRecords([owner, author]);
  }
});

test('Собственная видеобиблиотека учитывает изменение прав доступа', async () => {
  let owner;
  let author;

  try {
    owner = await createUser('my-library-owner');
    author = await createUser('foreign-video-author');

    const token = await signToken(owner);

    const createVideo = (uploadedBy, title, isPublic) =>
      Video.create({
        uploadedBy,
        title,
        duration: 45,
        size: 4096,
        videoUrl: `/uploads/videos/video/${randomUUID()}.mp4`,
        thumbnailUrl: `/uploads/videos/thumbnails/${randomUUID()}.jpg`,
        previewUrl: `/uploads/videos/previews/${randomUUID()}.mp4`,
        category: 'general',
        isPublic,
        viewsCount: 0,
      });

    const ownVideo = await createVideo(
      owner.id,
      'Собственное публичное видео',
      true
    );
    const foreignVideo = await createVideo(
      author.id,
      'Сохранённое чужое видео',
      true
    );

    await UserVideoLibrary.bulkCreate([
      { userId: owner.id, videoId: ownVideo.id },
      { userId: owner.id, videoId: foreignVideo.id },
    ]);

    const getLibrary = async () => {
      const response = await fetch(
        `${baseUrl}/api/uservideolibrary/?page=1&limit=10`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      assert.equal(response.status, 200);
      return response.json();
    };

    // Сначала оба видео доступны.
    let result = await getLibrary();

    assert.deepEqual(
      new Set(result.videos.map((video) => video.id)),
      new Set([ownVideo.id, foreignVideo.id])
    );
    assert.equal(result.pagination.totalVideos, 2);

    // Автор делает чужое видео приватным.
    await foreignVideo.update({ isPublic: false });

    result = await getLibrary();

    assert.deepEqual(
      result.videos.map((video) => video.id),
      [ownVideo.id]
    );
    assert.equal(result.pagination.totalVideos, 1);

    // Запись библиотеки сохраняется.
    assert.equal(
      await UserVideoLibrary.count({
        where: { userId: owner.id },
      }),
      2
    );

    // Дружба с автором возвращает доступ.
    await Friend.create({
      userId: owner.id,
      friendId: author.id,
      status: 'accepted',
    });

    result = await getLibrary();
    assert.equal(result.pagination.totalVideos, 2);

    // Блокировка запрещает доступ даже к публичному видео.
    await Friend.create({
      userId: author.id,
      friendId: owner.id,
      status: 'blocked',
    });

    await foreignVideo.update({ isPublic: true });

    result = await getLibrary();

    assert.deepEqual(
      result.videos.map((video) => video.id),
      [ownVideo.id]
    );
    assert.equal(result.pagination.totalVideos, 1);
  } finally {
    await destroyRecords([owner, author]);
  }
});

test('Своя видеобиблиотека учитывает изменение приватности и блокировки', async () => {
  let viewer;
  let author;

  try {
    viewer = await createUser('video-library-viewer');
    author = await createUser('video-library-author');

    const token = await signToken(viewer);

    const createVideo = (uploadedBy, title, isPublic) =>
      Video.create({
        uploadedBy,
        title,
        duration: 45,
        size: 4096,
        videoUrl: `/uploads/videos/video/${randomUUID()}.mp4`,
        thumbnailUrl: `/uploads/videos/thumbnails/${randomUUID()}.jpg`,
        previewUrl: `/uploads/videos/previews/${randomUUID()}.mp4`,
        category: 'general',
        isPublic,
      });

    const ownVideo = await createVideo(
      viewer.id,
      'Своё приватное видео',
      false
    );

    const foreignVideo = await createVideo(
      author.id,
      'Сохранённое чужое видео',
      true
    );

    await UserVideoLibrary.bulkCreate([
      { userId: viewer.id, videoId: ownVideo.id },
      { userId: viewer.id, videoId: foreignVideo.id },
    ]);

    const getLibrary = async () => {
      const response = await fetch(
        `${baseUrl}/api/uservideolibrary/?page=1&limit=10`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      assert.equal(response.status, 200);
      return response.json();
    };

    // Оба видео первоначально доступны.
    let result = await getLibrary();

    assert.deepEqual(
      new Set(result.videos.map((video) => video.id)),
      new Set([ownVideo.id, foreignVideo.id])
    );
    assert.equal(result.pagination.totalVideos, 2);

    // Автор делает чужое видео приватным.
    await foreignVideo.update({ isPublic: false });

    result = await getLibrary();

    assert.deepEqual(
      result.videos.map((video) => video.id),
      [ownVideo.id]
    );
    assert.equal(result.pagination.totalVideos, 1);

    // Запись библиотеки сохраняется.
    assert.equal(
      await UserVideoLibrary.count({
        where: { userId: viewer.id },
      }),
      2
    );

    // Дружба возвращает доступ к приватному видео.
    await Friend.create({
      userId: viewer.id,
      friendId: author.id,
      status: 'accepted',
    });

    result = await getLibrary();
    assert.equal(result.pagination.totalVideos, 2);

    // Обратная блокировка закрывает доступ,
    // даже если видео снова стало публичным.
    const blocked = await Friend.create({
      userId: author.id,
      friendId: viewer.id,
      status: 'blocked',
    });

    assert.equal(blocked.status, 'blocked');

    // Автор снял блокировку. Видео уже публичное.
    await blocked.destroy();

    await foreignVideo.update({ isPublic: true });

    result = await getLibrary();

    assert.deepEqual(
      result.videos.map((video) => video.id),
      [ownVideo.id, foreignVideo.id]
    );
    assert.equal(result.pagination.totalVideos, 2);
    assert.equal(result.pagination.hasMore, false);
  } finally {
    await destroyRecords([viewer, author]);
  }
});
