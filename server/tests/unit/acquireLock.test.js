const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { acquireLock } = require('../../src/utils/acquireLock');
const { redis } = require('../../src/lib/redis');
const { sequelize } = require('../../db/models');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Тесты разрешены только в socialnet_test');
}

before(async () => {
  await redis.ping();
});

beforeEach(async () => {
  await redis.del('test-lock-key');
});

after(async () => {
  await redis.del('test-lock-key');
  redis.disconnect();
  await sequelize.close();
});

test('acquireLock возвращает release для первого вызова', async () => {
  let release;

  try {
    release = await acquireLock('test-lock-key', 60);
    assert.ok(typeof release === 'function');

    const value = await redis.get('test-lock-key');
    assert.ok(value, 'Ключ должен быть установлен');

    await release();
    release = null;

    const afterRelease = await redis.get('test-lock-key');
    assert.equal(afterRelease, null, 'Ключ должен быть удалён');
  } finally {
    if (release) await release();
  }
});

test('acquireLock возвращает null, если лок уже занят', async () => {
  let release;

  try {
    release = await acquireLock('test-lock-key', 60);
    assert.ok(release);

    const second = await acquireLock('test-lock-key', 60);
    assert.equal(second, null, 'Второй вызов должен вернуть null');
  } finally {
    if (release) await release();
  }
});

test('release не удаляет чужой лок (проверка через value)', async () => {
  let release;
  let foreignRelease;

  try {
    release = await acquireLock('test-lock-key', 60);

    // Имитирует истечение TTL: другой экземпляр захватывает лок.
    await redis.del('test-lock-key');
    foreignRelease = await acquireLock('test-lock-key', 60);

    // Первый release не удаляет чужой лок.
    await release();
    release = null;

    const stillOwned = await redis.get('test-lock-key');
    assert.ok(stillOwned, 'Лок должен остаться за вторым инстансом');
  } finally {
    if (release) await release();
    if (foreignRelease) await foreignRelease();
  }
});

test('acquireLock устанавливает TTL', async () => {
  let release;

  try {
    release = await acquireLock('test-lock-key', 5);

    const ttl = await redis.ttl('test-lock-key');
    assert.ok(ttl > 0 && ttl <= 5, `TTL должен быть ~5 секунд, получено ${ttl}`);
  } finally {
    if (release) await release();
  }
});
