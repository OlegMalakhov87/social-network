const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');
const { randomUUID } = require('node:crypto');

const {
  sequelize,
  Post,
  Music,
  Video,
  News,
  TemporaryMedia,
  User,
  Friend,
} = require('../../db/models');
const { createError } = require('../../src/utils/createError');
const mediaAccessService = require('../../src/services/mediaAccessService');

after(async () => {
  await sequelize.close();
});

const assertHttpError = (error, statusCode, code) => {
  assert.ok(error);
  assert.equal(error.statusCode, statusCode);
  assert.equal(error.code, code);
};

/**
 * Проверяет, что assertMediaAccess направляет URL в модель опубликованной сущности.
 *
 * @param {string} mediaUrl - URL медиафайла
 * @param {import('sequelize').ModelStatic} model - Модель медиафайла
 * @param {number} currentUserId - Идентификатор текущего пользователя
 */
const assertMediaAccessRoutesToModel = async (
  mediaUrl,
  model,
  currentUserId
) => {
  const entityId = 501;

  const temporaryFindOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async () => null
  );
  const targetFindAllMock = mock.method(model, 'findAll', async () => [
    { id: entityId },
  ]);
  const targetFindByPkMock = mock.method(model, 'findByPk', async () => ({
    id: entityId,
    userId: 99,
    uploadedBy: 99,
    isPublic: true,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  const otherModels = [Post, Music, Video, News].filter(
    (item) => item !== model
  );
  const guardMocks = otherModels.map((otherModel) =>
    mock.method(otherModel, 'findAll', async () => {
      throw new Error(`${otherModel.name}.findAll не должен вызываться`);
    })
  );

  try {
    await mediaAccessService.assertMediaAccess(mediaUrl, currentUserId);

    assert.equal(temporaryFindOneMock.mock.callCount(), 1);
    assert.equal(targetFindAllMock.mock.callCount(), 1);
    guardMocks.forEach((guardMock) => {
      assert.equal(guardMock.mock.callCount(), 0);
    });
  } finally {
    temporaryFindOneMock.mock.restore();
    targetFindAllMock.mock.restore();
    targetFindByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
    guardMocks.forEach((guardMock) => guardMock.mock.restore());
  }
};

/**
 * Проверяет, что assertMediaAccess направляет URL в модель опубликованной новости.
 *
 * @param {string} mediaUrl - URL медиафайла
 * @param {number} currentUserId - Идентификатор текущего пользователя
 */
const assertMediaAccessRoutesToPublishedNews = async (
  mediaUrl,
  currentUserId
) => {
  const entityId = 601;

  const temporaryFindOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async () => null
  );
  const newsFindAllMock = mock.method(News, 'findAll', async () => [
    { id: entityId },
  ]);
  const newsFindByPkMock = mock.method(News, 'findByPk', async () => ({
    id: entityId,
    uploadedBy: 88,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  const guardMocks = [Post, Music, Video].map((otherModel) =>
    mock.method(otherModel, 'findAll', async () => {
      throw new Error(`${otherModel.name}.findAll не должен вызываться`);
    })
  );

  try {
    await mediaAccessService.assertMediaAccess(mediaUrl, currentUserId);

    assert.equal(temporaryFindOneMock.mock.callCount(), 1);
    assert.equal(newsFindAllMock.mock.callCount(), 1);
    guardMocks.forEach((guardMock) => {
      assert.equal(guardMock.mock.callCount(), 0);
    });
  } finally {
    temporaryFindOneMock.mock.restore();
    newsFindAllMock.mock.restore();
    newsFindByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
    guardMocks.forEach((guardMock) => guardMock.mock.restore());
  }
};

/**
 * Проверяет фильтр findOne для временного медиафайла.
 *
 * @param {object} options - Аргументы Sequelize findOne
 * @param {string} mediaUrl - Ожидаемый URL
 * @param {number} currentUserId - Ожидаемый владелец
 */
const assertTemporaryMediaFindOneWhere = (options, mediaUrl, currentUserId) => {
  assert.equal(options.where.url, mediaUrl);
  assert.equal(options.where.userId, currentUserId);

  const minExpiresAt = options.where.expiresAt[Op.gt];

  assert.ok(minExpiresAt instanceof Date);
  assert.ok(minExpiresAt.getTime() <= Date.now());
  assert.deepEqual(options.attributes, ['id']);
};

/**
 * Мокает Friend.findAll для getBlockedUserIds.
 *
 * @param {number[]} blockedPeerIds - ID пользователей в блокировке с currentUserId
 * @param {number} currentUserId - Идентификатор текущего пользователя
 * @returns {import('node:test').Mock}
 */
const mockBlockedRelationships = (blockedPeerIds, currentUserId) =>
  mock.method(Friend, 'findAll', async (options) => {
    assert.equal(options.where.status, 'blocked');
    assert.deepEqual(options.where[Op.or], [
      { userId: currentUserId },
      { friendId: currentUserId },
    ]);

    if (blockedPeerIds.length === 0) {
      return [];
    }

    return blockedPeerIds.map((peerId) => ({
      userId: currentUserId,
      friendId: peerId,
    }));
  });

test('Отклоняет запрос без URL медиафайла', async () => {
  const findAllMock = mock.method(Post, 'findAll', async () => {
    throw new Error('Post.findAll не должен вызываться');
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertPostMediaAccess('', 1),
      (error) => {
        assertHttpError(error, 400, 'MEDIA_URL_REQUIRED');
        assert.equal(error.message, 'URL медиафайла не указан');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 0);
  } finally {
    findAllMock.mock.restore();
  }
});

test('Отклоняет запрос, если публикация с таким URL не найдена', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const findAllMock = mock.method(Post, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertPostMediaAccess(mediaUrl, 7),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 1);

    const [options] = findAllMock.mock.calls[0].arguments;
    const orConditions = options.where[Op.or];

    assert.deepEqual(orConditions, [
      { postUrl: mediaUrl },
      { previewUrl: mediaUrl },
      { thumbnailUrl: mediaUrl },
    ]);
    assert.deepEqual(options.attributes, ['id']);
  } finally {
    findAllMock.mock.restore();
  }
});

test('Разрешает доступ, если публикация видима пользователю', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const postId = 15;
  const currentUserId = 3;

  const findAllMock = mock.method(Post, 'findAll', async () => [
    { id: postId },
  ]);
  const findByPkMock = mock.method(Post, 'findByPk', async () => ({
    id: postId,
    userId: 99,
    isPublic: true,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await mediaAccessService.assertPostMediaAccess(mediaUrl, currentUserId);

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);

    const [entityId, findByPkOptions] = findByPkMock.mock.calls[0].arguments;

    assert.equal(entityId, postId);
    assert.deepEqual(findByPkOptions.attributes, ['id', 'userId', 'isPublic']);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Запрещает доступ, если ни одна публикация недоступна пользователю', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const postId = 22;
  const currentUserId = 5;

  const findAllMock = mock.method(Post, 'findAll', async () => [
    { id: postId },
  ]);
  const findByPkMock = mock.method(Post, 'findByPk', async () => ({
    id: postId,
    userId: 99,
    isPublic: false,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertPostMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Разрешает доступ, если первая публикация недоступна, а вторая видима', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const hiddenPostId = 10;
  const visiblePostId = 11;
  const currentUserId = 8;

  const findAllMock = mock.method(Post, 'findAll', async () => [
    { id: hiddenPostId },
    { id: visiblePostId },
  ]);

  const findByPkMock = mock.method(Post, 'findByPk', async (id) => {
    if (id === hiddenPostId) {
      return { id: hiddenPostId, userId: 99, isPublic: false };
    }

    if (id === visiblePostId) {
      return { id: visiblePostId, userId: 100, isPublic: true };
    }

    return null;
  });

  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await mediaAccessService.assertPostMediaAccess(mediaUrl, currentUserId);

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 2);
    assert.equal(friendFindAllMock.mock.callCount(), 2);

    assert.equal(findByPkMock.mock.calls[0].arguments[0], hiddenPostId);
    assert.equal(findByPkMock.mock.calls[1].arguments[0], visiblePostId);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Запрещает доступ, если ни одна публикация недоступна пользователю, возвращается 404 (MEDIA_NOT_FOUND)', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const postOne = 22;
  const postTwo = 23;
  const currentUserId = 5;

  const findAllMock = mock.method(Post, 'findAll', async () => [
    { id: postOne },
    { id: postTwo },
  ]);

  const findByPkMock = mock.method(Post, 'findByPk', async (id) => {
    if (id === postOne) {
      return { id: postOne, userId: 99, isPublic: false };
    }

    if (id === postTwo) {
      return { id: postTwo, userId: 100, isPublic: false };
    }

    return null;
  });

  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertPostMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 2);
    assert.equal(friendFindAllMock.mock.callCount(), 2);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Пробрасывает ошибку базы данных без преобразования в 404', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const postId = 33;
  const dbError = new Error('connection refused');
  dbError.name = 'SequelizeConnectionError';

  const findAllMock = mock.method(Post, 'findAll', async () => [
    { id: postId },
  ]);
  const findByPkMock = mock.method(Post, 'findByPk', async () => {
    throw dbError;
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertPostMediaAccess(mediaUrl, 1),
      (error) => {
        assert.equal(error, dbError);
        assert.notEqual(error.code, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
  }
});

test('Музыка: ищет по audioUrl и coverUrl', async () => {
  const mediaUrl = `/uploads/music/tracks/${randomUUID()}.mp3`;
  const findAllMock = mock.method(Music, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertMusicMediaAccess(mediaUrl, 1),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    const [options] = findAllMock.mock.calls[0].arguments;
    const orConditions = options.where[Op.or];

    assert.deepEqual(orConditions, [
      { audioUrl: mediaUrl },
      { coverUrl: mediaUrl },
    ]);
    assert.deepEqual(options.attributes, ['id']);
  } finally {
    findAllMock.mock.restore();
  }
});

test('Музыка: разрешает доступ к видимому треку', async () => {
  const mediaUrl = `/uploads/music/tracks/${randomUUID()}.mp3`;
  const musicId = 41;
  const currentUserId = 6;

  const findAllMock = mock.method(Music, 'findAll', async () => [
    { id: musicId },
  ]);
  const findByPkMock = mock.method(Music, 'findByPk', async () => ({
    id: musicId,
    uploadedBy: 99,
    isPublic: true,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await mediaAccessService.assertMusicMediaAccess(mediaUrl, currentUserId);

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);

    const [entityId, findByPkOptions] = findByPkMock.mock.calls[0].arguments;

    assert.equal(entityId, musicId);
    assert.deepEqual(findByPkOptions.attributes, [
      'id',
      'uploadedBy',
      'isPublic',
    ]);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Музыка: запрещает доступ к недоступному треку', async () => {
  const mediaUrl = `/uploads/music/covers/${randomUUID()}.jpg`;
  const musicId = 42;
  const currentUserId = 6;

  const findAllMock = mock.method(Music, 'findAll', async () => [
    { id: musicId },
  ]);
  const findByPkMock = mock.method(Music, 'findByPk', async () => ({
    id: musicId,
    uploadedBy: 99,
    isPublic: false,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertMusicMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Видео: ищет по videoUrl, previewUrl и thumbnailUrl', async () => {
  const mediaUrl = `/uploads/videos/video/${randomUUID()}.mp4`;
  const findAllMock = mock.method(Video, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertVideoMediaAccess(mediaUrl, 1),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    const [options] = findAllMock.mock.calls[0].arguments;
    const orConditions = options.where[Op.or];

    assert.deepEqual(orConditions, [
      { videoUrl: mediaUrl },
      { previewUrl: mediaUrl },
      { thumbnailUrl: mediaUrl },
    ]);
    assert.deepEqual(options.attributes, ['id']);
  } finally {
    findAllMock.mock.restore();
  }
});

test('Видео: разрешает доступ к видимому ролику', async () => {
  const mediaUrl = `/uploads/videos/thumbnails/${randomUUID()}.jpg`;
  const videoId = 51;
  const currentUserId = 9;

  const findAllMock = mock.method(Video, 'findAll', async () => [
    { id: videoId },
  ]);
  const findByPkMock = mock.method(Video, 'findByPk', async () => ({
    id: videoId,
    uploadedBy: 88,
    isPublic: true,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await mediaAccessService.assertVideoMediaAccess(mediaUrl, currentUserId);

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);

    const [entityId, findByPkOptions] = findByPkMock.mock.calls[0].arguments;

    assert.equal(entityId, videoId);
    assert.deepEqual(findByPkOptions.attributes, [
      'id',
      'uploadedBy',
      'isPublic',
    ]);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Видео: запрещает доступ к недоступному ролику', async () => {
  const mediaUrl = `/uploads/videos/previews/${randomUUID()}.mp4`;
  const videoId = 52;
  const currentUserId = 9;

  const findAllMock = mock.method(Video, 'findAll', async () => [
    { id: videoId },
  ]);
  const findByPkMock = mock.method(Video, 'findByPk', async () => ({
    id: videoId,
    uploadedBy: 88,
    isPublic: false,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertVideoMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Новости: ищет по newsUrl, previewUrl и thumbnailUrl', async () => {
  const mediaUrl = `/uploads/news/images/${randomUUID()}.jpg`;
  const findAllMock = mock.method(News, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertNewsMediaAccess(mediaUrl, 1),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    const [options] = findAllMock.mock.calls[0].arguments;
    const orConditions = options.where[Op.or];

    assert.deepEqual(orConditions, [
      { newsUrl: mediaUrl },
      { previewUrl: mediaUrl },
      { thumbnailUrl: mediaUrl },
    ]);
    assert.deepEqual(options.attributes, ['id']);
  } finally {
    findAllMock.mock.restore();
  }
});

test('Новости: разрешает доступ авторизованному пользователю без блокировки', async () => {
  const mediaUrl = `/uploads/news/previews/${randomUUID()}.mp4`;
  const newsId = 61;
  const currentUserId = 12;

  const findAllMock = mock.method(News, 'findAll', async () => [
    { id: newsId },
  ]);
  const findByPkMock = mock.method(News, 'findByPk', async () => ({
    id: newsId,
    uploadedBy: 99,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await mediaAccessService.assertNewsMediaAccess(mediaUrl, currentUserId);

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);

    const [entityId, findByPkOptions] = findByPkMock.mock.calls[0].arguments;

    assert.equal(entityId, newsId);
    assert.deepEqual(findByPkOptions.attributes, ['id', 'uploadedBy']);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Новости: запрещает доступ при блокировке с автором', async () => {
  const mediaUrl = `/uploads/news/videos/${randomUUID()}.mp4`;
  const newsId = 62;
  const currentUserId = 12;

  const findAllMock = mock.method(News, 'findAll', async () => [
    { id: newsId },
  ]);
  const findByPkMock = mock.method(News, 'findByPk', async () => ({
    id: newsId,
    uploadedBy: 99,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => [
    { status: 'blocked' },
  ]);

  try {
    await assert.rejects(
      () => mediaAccessService.assertNewsMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 1);
    assert.equal(findByPkMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);
  } finally {
    findAllMock.mock.restore();
    findByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Временный файл: разрешает доступ к собственной действующей записи', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const currentUserId = 4;
  const temporaryMediaId = 901;

  const findOneMock = mock.method(TemporaryMedia, 'findOne', async () => ({
    id: temporaryMediaId,
  }));

  try {
    await mediaAccessService.assertTemporaryMediaAccess(
      mediaUrl,
      currentUserId
    );

    assert.equal(findOneMock.mock.callCount(), 1);

    const [options] = findOneMock.mock.calls[0].arguments;
    assertTemporaryMediaFindOneWhere(options, mediaUrl, currentUserId);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Временный файл: отклоняет чужую запись (404 MEDIA_NOT_FOUND)', async () => {
  const mediaUrl = `/uploads/music/covers/${randomUUID()}.jpg`;
  const ownerUserId = 2;
  const currentUserId = 8;

  const findOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async (options) => {
      assert.equal(options.where.userId, currentUserId);
      assert.notEqual(options.where.userId, ownerUserId);
      return null;
    }
  );

  try {
    await assert.rejects(
      () =>
        mediaAccessService.assertTemporaryMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findOneMock.mock.callCount(), 1);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Временный файл: отклоняет истёкшую запись (404 MEDIA_NOT_FOUND)', async () => {
  const mediaUrl = `/uploads/music/tracks/${randomUUID()}.mp3`;
  const currentUserId = 4;
  const expiredAt = new Date(Date.now() - 60_000);

  const findOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async ({ where }) => {
      return expiredAt > where.expiresAt[Op.gt] ? { id: 901 } : null;
    }
  );

  try {
    await assert.rejects(
      () =>
        mediaAccessService.assertTemporaryMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    assert.equal(findOneMock.mock.callCount(), 1);

    const [options] = findOneMock.mock.calls[0].arguments;
    assertTemporaryMediaFindOneWhere(options, mediaUrl, currentUserId);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Временный файл: отклоняет отсутствующую запись (404 MEDIA_NOT_FOUND)', async () => {
  const mediaUrl = `/uploads/videos/video/${randomUUID()}.mp4`;
  const currentUserId = 11;

  const findOneMock = mock.method(TemporaryMedia, 'findOne', async () => null);

  try {
    await assert.rejects(
      () =>
        mediaAccessService.assertTemporaryMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findOneMock.mock.callCount(), 1);

    const [options] = findOneMock.mock.calls[0].arguments;
    assertTemporaryMediaFindOneWhere(options, mediaUrl, currentUserId);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Временный файл: пробрасывает ошибку PostgreSQL без преобразования в 404', async () => {
  const mediaUrl = `/uploads/music/tracks/${randomUUID()}.mp3`;
  const dbError = new Error('connection refused');
  dbError.name = 'SequelizeConnectionError';

  const findOneMock = mock.method(TemporaryMedia, 'findOne', async () => {
    throw dbError;
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertTemporaryMediaAccess(mediaUrl, 1),
      (error) => {
        assert.equal(error, dbError);
        assert.notEqual(error.code, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    assert.equal(findOneMock.mock.callCount(), 1);
  } finally {
    findOneMock.mock.restore();
  }
});

test('Аватар: разрешает доступ к собственному avatarUrl', async () => {
  const mediaUrl = `/uploads/avatars/${randomUUID()}.jpg`;
  const currentUserId = 7;

  const findAllUsersMock = mock.method(User, 'findAll', async () => [
    { id: currentUserId },
  ]);
  const friendFindAllMock = mockBlockedRelationships([], currentUserId);

  try {
    await mediaAccessService.assertAvatarMediaAccess(mediaUrl, currentUserId);

    assert.equal(findAllUsersMock.mock.callCount(), 1);

    const [options] = findAllUsersMock.mock.calls[0].arguments;

    assert.equal(options.where.avatarUrl, mediaUrl);
    assert.deepEqual(options.attributes, ['id']);
    assert.equal(friendFindAllMock.mock.callCount(), 1);
  } finally {
    findAllUsersMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Аватар: разрешает доступ к avatarUrl другого пользователя без блокировки', async () => {
  const mediaUrl = `/uploads/avatars/${randomUUID()}.jpg`;
  const ownerId = 91;
  const currentUserId = 7;

  const findAllUsersMock = mock.method(User, 'findAll', async () => [
    { id: ownerId },
  ]);
  const friendFindAllMock = mockBlockedRelationships([], currentUserId);

  try {
    await mediaAccessService.assertAvatarMediaAccess(mediaUrl, currentUserId);

    assert.equal(findAllUsersMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);
  } finally {
    findAllUsersMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Аватар: разрешает доступ при переиспользуемом URL, если хотя бы один владелец не заблокирован', async () => {
  const mediaUrl = `/uploads/avatars/${randomUUID()}.jpg`;
  const blockedOwnerId = 50;
  const visibleOwnerId = 51;
  const currentUserId = 7;

  const findAllUsersMock = mock.method(User, 'findAll', async () => [
    { id: blockedOwnerId },
    { id: visibleOwnerId },
  ]);
  const friendFindAllMock = mockBlockedRelationships(
    [blockedOwnerId],
    currentUserId
  );

  try {
    await mediaAccessService.assertAvatarMediaAccess(mediaUrl, currentUserId);

    assert.equal(findAllUsersMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);
  } finally {
    findAllUsersMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Аватар: запрещает доступ при блокировке с владельцем (404 MEDIA_NOT_FOUND)', async () => {
  const mediaUrl = `/uploads/avatars/${randomUUID()}.jpg`;
  const ownerId = 91;
  const currentUserId = 7;

  const findAllUsersMock = mock.method(User, 'findAll', async () => [
    { id: ownerId },
  ]);
  const friendFindAllMock = mockBlockedRelationships([ownerId], currentUserId);

  try {
    await assert.rejects(
      () => mediaAccessService.assertAvatarMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(findAllUsersMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 1);
  } finally {
    findAllUsersMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Аватар: возвращает 404, если avatarUrl не привязан к пользователю', async () => {
  const mediaUrl = `/uploads/avatars/${randomUUID()}.jpg`;
  const currentUserId = 7;

  const findAllUsersMock = mock.method(User, 'findAll', async () => []);
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => {
    throw new Error('Friend.findAll не должен вызываться');
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertAvatarMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    assert.equal(findAllUsersMock.mock.callCount(), 1);
    assert.equal(friendFindAllMock.mock.callCount(), 0);
  } finally {
    findAllUsersMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('Аватар: пробрасывает ошибку PostgreSQL без преобразования в 404', async () => {
  const mediaUrl = `/uploads/avatars/${randomUUID()}.jpg`;
  const dbError = new Error('connection refused');
  dbError.name = 'SequelizeConnectionError';

  const findAllUsersMock = mock.method(User, 'findAll', async () => {
    throw dbError;
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertAvatarMediaAccess(mediaUrl, 1),
      (error) => {
        assert.equal(error, dbError);
        assert.notEqual(error.code, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    assert.equal(findAllUsersMock.mock.callCount(), 1);
  } finally {
    findAllUsersMock.mock.restore();
  }
});

test('Пробрасывает ошибку Post.findAll без преобразования в 404', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const dbError = createError('database unavailable', 503, 'DB_UNAVAILABLE');

  const findAllMock = mock.method(Post, 'findAll', async () => {
    throw dbError;
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertPostMediaAccess(mediaUrl, 1),
      (error) => {
        assert.equal(error, dbError);
        assert.equal(error.code, 'DB_UNAVAILABLE');
        return true;
      }
    );

    assert.equal(findAllMock.mock.callCount(), 1);
  } finally {
    findAllMock.mock.restore();
  }
});

test('assertMediaAccess: собственный временный файл без проверки опубликованной сущности', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const currentUserId = 3;

  const temporaryFindOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async () => ({
      id: 100,
    })
  );
  const postFindAllMock = mock.method(Post, 'findAll', async () => {
    throw new Error('Post.findAll не должен вызываться для временного файла');
  });

  try {
    await mediaAccessService.assertMediaAccess(mediaUrl, currentUserId);

    assert.equal(temporaryFindOneMock.mock.callCount(), 1);
    assert.equal(postFindAllMock.mock.callCount(), 0);
  } finally {
    temporaryFindOneMock.mock.restore();
    postFindAllMock.mock.restore();
  }
});

test('assertMediaAccess: приватный опубликованный файл возвращает 404 MEDIA_NOT_FOUND', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const postId = 77;
  const currentUserId = 4;

  const temporaryFindOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async () => null
  );
  const postFindAllMock = mock.method(Post, 'findAll', async () => [
    { id: postId },
  ]);
  const postFindByPkMock = mock.method(Post, 'findByPk', async () => ({
    id: postId,
    userId: 99,
    isPublic: false,
  }));
  const friendFindAllMock = mock.method(Friend, 'findAll', async () => []);

  try {
    await assert.rejects(
      () => mediaAccessService.assertMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        return true;
      }
    );

    assert.equal(temporaryFindOneMock.mock.callCount(), 1);
    assert.equal(postFindAllMock.mock.callCount(), 1);
    assert.equal(postFindByPkMock.mock.callCount(), 1);
  } finally {
    temporaryFindOneMock.mock.restore();
    postFindAllMock.mock.restore();
    postFindByPkMock.mock.restore();
    friendFindAllMock.mock.restore();
  }
});

test('assertMediaAccess: неизвестный каталог возвращает 404 MEDIA_NOT_FOUND', async () => {
  const mediaUrl = `/uploads/unknown/images/${randomUUID()}.jpg`;
  const currentUserId = 2;

  const temporaryFindOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async () => null
  );
  const postFindAllMock = mock.method(Post, 'findAll', async () => {
    throw new Error(
      'Post.findAll не должен вызываться для неизвестного каталога'
    );
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(temporaryFindOneMock.mock.callCount(), 0);
    assert.equal(postFindAllMock.mock.callCount(), 0);
  } finally {
    temporaryFindOneMock.mock.restore();
    postFindAllMock.mock.restore();
  }
});

test('assertMediaAccess: неизвестный каталог возвращает 404 MEDIA_NOT_FOUND даже если временный файл существует', async () => {
  const mediaUrl = `/uploads/unknown/images/${randomUUID()}.jpg`;
  const currentUserId = 2;

  const temporaryFindOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async () => ({
      id: 100,
    })
  );
  const postFindAllMock = mock.method(Post, 'findAll', async () => {
    throw new Error(
      'Post.findAll не должен вызываться для неизвестного каталога'
    );
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertMediaAccess(mediaUrl, currentUserId),
      (error) => {
        assertHttpError(error, 404, 'MEDIA_NOT_FOUND');
        assert.equal(error.message, 'Медиафайл не найден');
        return true;
      }
    );

    assert.equal(temporaryFindOneMock.mock.callCount(), 0);
    assert.equal(postFindAllMock.mock.callCount(), 0);
  } finally {
    temporaryFindOneMock.mock.restore();
    postFindAllMock.mock.restore();
  }
});

test('assertMediaAccess: ошибка PostgreSQL при проверке TemporaryMedia пробрасывается выше', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  const dbError = new Error('connection refused');
  dbError.name = 'SequelizeConnectionError';

  const temporaryFindOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async () => {
      throw dbError;
    }
  );
  const postFindAllMock = mock.method(Post, 'findAll', async () => {
    throw new Error(
      'Post.findAll не должен вызываться при ошибке TemporaryMedia'
    );
  });

  try {
    await assert.rejects(
      () => mediaAccessService.assertMediaAccess(mediaUrl, 1),
      (error) => {
        assert.equal(error, dbError);
        return true;
      }
    );

    assert.equal(temporaryFindOneMock.mock.callCount(), 1);
    assert.equal(postFindAllMock.mock.callCount(), 0);
  } finally {
    temporaryFindOneMock.mock.restore();
    postFindAllMock.mock.restore();
  }
});

test('assertMediaAccess: маршрутизация post вызывает Post.findAll', async () => {
  const mediaUrl = `/uploads/posts/images/${randomUUID()}.jpg`;
  await assertMediaAccessRoutesToModel(mediaUrl, Post, 12);
});

test('assertMediaAccess: маршрутизация music вызывает Music.findAll', async () => {
  const mediaUrl = `/uploads/music/tracks/${randomUUID()}.mp3`;
  await assertMediaAccessRoutesToModel(mediaUrl, Music, 13);
});

test('assertMediaAccess: маршрутизация video вызывает Video.findAll', async () => {
  const mediaUrl = `/uploads/videos/video/${randomUUID()}.mp4`;
  await assertMediaAccessRoutesToModel(mediaUrl, Video, 14);
});

test('assertMediaAccess: маршрутизация news вызывает News.findAll', async () => {
  const mediaUrl = `/uploads/news/images/${randomUUID()}.jpg`;
  await assertMediaAccessRoutesToPublishedNews(mediaUrl, 15);
});

test('assertMediaAccess: маршрутизация avatar вызывает User.findAll', async () => {
  const mediaUrl = `/uploads/avatars/${randomUUID()}.jpg`;
  const currentUserId = 16;

  const temporaryFindOneMock = mock.method(
    TemporaryMedia,
    'findOne',
    async () => null
  );
  const userFindAllMock = mock.method(User, 'findAll', async () => [
    { id: currentUserId },
  ]);
  const friendFindAllMock = mockBlockedRelationships([], currentUserId);

  const guardMocks = [Post, Music, Video, News].map((model) =>
    mock.method(model, 'findAll', async () => {
      throw new Error(`${model.name}.findAll не должен вызываться для avatar`);
    })
  );

  try {
    await mediaAccessService.assertMediaAccess(mediaUrl, currentUserId);

    assert.equal(temporaryFindOneMock.mock.callCount(), 1);
    assert.equal(userFindAllMock.mock.callCount(), 1);
    guardMocks.forEach((guardMock) => {
      assert.equal(guardMock.mock.callCount(), 0);
    });
  } finally {
    temporaryFindOneMock.mock.restore();
    userFindAllMock.mock.restore();
    friendFindAllMock.mock.restore();
    guardMocks.forEach((guardMock) => guardMock.mock.restore());
  }
});
