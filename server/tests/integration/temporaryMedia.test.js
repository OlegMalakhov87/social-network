const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

const { sequelize, User, TemporaryMedia } = require('../../db/models');
const temporaryMediaService = require('../../src/services/temporaryMediaService');
const { destroyRecords, destroyByIds } = require('../../tests/helpers/cleanup');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Интеграционные тесты разрешены только в socialnet_test');
}

after(async () => {
  await sequelize.close();
});

test('registerMany создаёт временную запись с корректным TTL', async () => {
  let uniqueId;
  let email;
  let url;
  let passwordHash;
  let user;

  try {
    uniqueId = `${Date.now()}-${process.pid}`;
    email = `media-test-${uniqueId}@example.com`;
    url = `/uploads/test/avatar-${uniqueId}.png`;
    passwordHash = await bcrypt.hash('test-password', 4);
    user = await User.create({
      name: 'Test User',
      email,
      passwordHash,
    });

    const beforeRegistration = Date.now();

    const records = await temporaryMediaService.registerMany([
      {
        userId: user.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    const afterRegistration = Date.now();

    assert.equal(records.length, 1);

    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.ok(media, 'Временная запись должна существовать');

    assert.equal(media.userId, user.id);
    assert.equal(media.url, url);
    assert.equal(media.mediaType, 'image');
    assert.equal(media.fieldName, 'avatarUrl');

    const ttl = 24 * 60 * 60 * 1000;
    const expiresAt = media.expiresAt.getTime();

    assert.ok(
      expiresAt >= beforeRegistration + ttl,
      'Срок действия не должен быть раньше ожидаемого'
    );

    assert.ok(
      expiresAt <= afterRegistration + ttl,
      'Срок действия не должен быть позже ожидаемого'
    );
  } finally {
    await destroyByIds(User, user.id);
  }
});

test('commitMany сохраняет временную запись при откате транзакции', async () => {
  let user;

  try {
    const uniqueId = `${Date.now()}-${process.pid}`;
    const url = `/uploads/test/rollback-${uniqueId}.png`;

    user = await User.create({
      name: 'Rollback Test User',
      email: `rollback-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });

    await temporaryMediaService.registerMany([
      {
        userId: user.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    await assert.rejects(
      sequelize.transaction(async (transaction) => {
        await temporaryMediaService.commitMany(
          user.id,
          [{ url, fieldName: 'avatarUrl' }],
          { transaction }
        );

        // Имитирует ошибку обновления профиля.
        throw new Error('PROFILE_UPDATE_FAILED');
      }),
      /PROFILE_UPDATE_FAILED/
    );

    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.ok(
      media,
      'После отката транзакции временная запись должна сохраниться'
    );

    assert.equal(media.userId, user.id);
    assert.equal(media.fieldName, 'avatarUrl');
  } finally {
    await destroyByIds(User, user.id);
  }
});

test('commitMany запрещает фиксировать чужой медиафайл', async () => {
  let owner;
  let anotherUser;

  try {
    const uniqueId = `${Date.now()}-${process.pid}`;
    const url = `/uploads/test/ownership-${uniqueId}.png`;
    const passwordHash = await bcrypt.hash('test-password', 4);

    owner = await User.create({
      name: 'Media Owner',
      email: `owner-${uniqueId}@example.com`,
      passwordHash,
    });

    anotherUser = await User.create({
      name: 'Another User',
      email: `another-${uniqueId}@example.com`,
      passwordHash,
    });

    await temporaryMediaService.registerMany([
      {
        userId: owner.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    await assert.rejects(
      temporaryMediaService.commitMany(anotherUser.id, [
        { url, fieldName: 'avatarUrl' },
      ]),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, 'TEMPORARY_MEDIA_FORBIDDEN');
        return true;
      }
    );

    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.ok(media, 'Чужая временная запись не должна удаляться');

    assert.equal(media.userId, owner.id);
  } finally {
    await destroyRecords([anotherUser, owner]);
  }
});

test('commitMany запрещает фиксировать просроченный медиафайл', async () => {
  let uniqueId;
  let url;
  let user;

  try {
    uniqueId = `${Date.now()}-${process.pid}`;
    url = `/uploads/test/expired-${uniqueId}.png`;
    user = await User.create({
      name: 'Expired Media Test User',
      email: `expired-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });

    // Регистрирует временный файл.
    await temporaryMediaService.registerMany([
      {
        userId: user.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    // Переносит срок действия в прошлое.
    const expiredAt = new Date(Date.now() - 60_000);

    await TemporaryMedia.update({ expiresAt: expiredAt }, { where: { url } });

    // Фиксация завершается ошибкой.
    await assert.rejects(
      temporaryMediaService.commitMany(user.id, [
        { url, fieldName: 'avatarUrl' },
      ]),
      {
        statusCode: 410,
        code: 'TEMPORARY_MEDIA_EXPIRED',
      }
    );

    // Запись остаётся в базе.
    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.ok(
      media,
      'Просроченная временная запись должна сохраниться после отказа'
    );

    assert.equal(media.userId, user.id);
    assert.equal(media.expiresAt.getTime(), expiredAt.getTime());
  } finally {
    await destroyByIds(User, user.id);
  }
});

test('commitMany запрещает использовать медиафайл с другим fieldName', async () => {
  let uniqueId;
  let url;
  let user;

  try {
    uniqueId = `${Date.now()}-${process.pid}`;
    url = `/uploads/test/field-${uniqueId}.png`;
    user = await User.create({
      name: 'Field Name Test User',
      email: `field-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });

    // Файл зарегистрирован для аватара.
    await temporaryMediaService.registerMany([
      {
        userId: user.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    // Пытается использовать файл для другого поля.
    await assert.rejects(
      temporaryMediaService.commitMany(user.id, [
        { url, fieldName: 'postImage' },
      ]),
      {
        statusCode: 403,
        code: 'TEMPORARY_MEDIA_FORBIDDEN',
      }
    );

    // Запись владельца сохраняется.
    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.ok(media);
    assert.equal(media.userId, user.id);
    assert.equal(media.fieldName, 'avatarUrl');
  } finally {
    await destroyByIds(User, user.id);
  }
});

test('commitMany отклоняет медиафайл без fieldName', async () => {
  let uniqueId;
  let url;
  let user;

  try {
    uniqueId = `${Date.now()}-${process.pid}`;
    url = `/uploads/test/missing-field-${uniqueId}.png`;
    user = await User.create({
      name: 'Missing Field Test User',
      email: `missing-field-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });

    await temporaryMediaService.registerMany([
      {
        userId: user.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    await assert.rejects(temporaryMediaService.commitMany(user.id, [{ url }]), {
      statusCode: 400,
      code: 'INVALID_TEMPORARY_MEDIA',
    });

    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.ok(media);
    assert.equal(media.fieldName, 'avatarUrl');
  } finally {
    await destroyByIds(User, user.id);
  }
});

test('commitMany удаляет временную запись после успешной фиксации', async () => {
  let uniqueId;
  let url;
  let user;

  try {
    uniqueId = `${Date.now()}-${process.pid}`;
    url = `/uploads/test/commit-${uniqueId}.png`;
    user = await User.create({
      name: 'Commit Media Test User',
      email: `commit-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });

    // Регистрирует временный файл.
    await temporaryMediaService.registerMany([
      {
        userId: user.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    // Фиксирует файл.
    const committedRecords = await temporaryMediaService.commitMany(user.id, [
      { url, fieldName: 'avatarUrl' },
    ]);

    // Служба вернула обработанную запись.
    assert.equal(committedRecords.length, 1);
    assert.equal(committedRecords[0].url, url);

    // Временная запись удалена из базы.
    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.equal(media, null);
  } finally {
    await destroyByIds(User, user.id);
  }
});

test('removeMany удаляет временный медиафайл пользователя', async () => {
  let uniqueId;
  let url;
  let user;

  try {
    uniqueId = `${Date.now()}-${process.pid}`;
    url = `/uploads/test/remove-${uniqueId}.png`;
    user = await User.create({
      name: 'Remove Media Test User',
      email: `remove-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });

    // Регистрирует временный файл.
    await temporaryMediaService.registerMany([
      {
        userId: user.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    // Отменяет временную загрузку.
    const result = await temporaryMediaService.removeMany(user.id, [
      { url, fieldName: 'avatarUrl' },
    ]);

    // Метод сообщает об удалении одной записи.
    assert.equal(result.deleted, 1);

    // Запись отсутствует в базе.
    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.equal(media, null);
  } finally {
    await destroyByIds(User, user.id);
  }
});

test('removeMany не удаляет чужой временный медиафайл', async () => {
  let uniqueId;
  let url;
  let owner;
  let anotherUser;

  try {
    uniqueId = `${Date.now()}-${process.pid}`;
    url = `/uploads/test/foreign-remove-${uniqueId}.png`;
    owner = await User.create({
      name: 'Media Owner',
      email: `remove-owner-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });

    anotherUser = await User.create({
      name: 'Another User',
      email: `remove-other-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });
    // Файл принадлежит владельцу.
    await temporaryMediaService.registerMany([
      {
        userId: owner.id,
        url,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    // Другой пользователь пытается удалить файл.
    const result = await temporaryMediaService.removeMany(anotherUser.id, [
      { url, fieldName: 'avatarUrl' },
    ]);

    // Ни одна запись не удалена.
    assert.equal(result.deleted, 0);

    // Файл по-прежнему принадлежит владельцу.
    const media = await TemporaryMedia.findOne({
      where: { url },
    });

    assert.ok(media);
    assert.equal(media.userId, owner.id);
    assert.equal(media.fieldName, 'avatarUrl');
  } finally {
    if (anotherUser) {
      await anotherUser.destroy();
    }
    await destroyByIds(User, owner.id);
  }
});

test('cleanupExpired удаляет просроченные записи и сохраняет действующие', async () => {
  let uniqueId;
  let expiredUrl;
  let activeUrl;
  let user;

  try {
    uniqueId = `${Date.now()}-${process.pid}`;
    expiredUrl = `/uploads/test/cleanup-expired-${uniqueId}.png`;
    activeUrl = `/uploads/test/cleanup-active-${uniqueId}.png`;
    user = await User.create({
      name: 'Cleanup Test User',
      email: `cleanup-${uniqueId}@example.com`,
      passwordHash: await bcrypt.hash('test-password', 4),
    });

    // Создает два временных медиафайла.
    await temporaryMediaService.registerMany([
      {
        userId: user.id,
        url: expiredUrl,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
      {
        userId: user.id,
        url: activeUrl,
        mediaType: 'image',
        fieldName: 'avatarUrl',
      },
    ]);

    // Делает просроченным только первый файл.
    await TemporaryMedia.update(
      { expiresAt: new Date(Date.now() - 60_000) },
      { where: { url: expiredUrl } }
    );

    // Запускает очистку.
    await temporaryMediaService.cleanupExpired();

    // Просроченная запись удалена.
    const expiredMedia = await TemporaryMedia.findOne({
      where: { url: expiredUrl },
    });

    assert.equal(expiredMedia, null);

    // Действующая запись сохранена.
    const activeMedia = await TemporaryMedia.findOne({
      where: { url: activeUrl },
    });

    assert.ok(activeMedia);
    assert.equal(activeMedia.userId, user.id);
  } finally {
    await destroyByIds(User, user.id);
  }
});
