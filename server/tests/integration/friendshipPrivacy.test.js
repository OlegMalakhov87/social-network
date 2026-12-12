const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');

const app = require('../../src/app');
const { redis } = require('../../src/lib/redis');
const refreshSessionService = require('../../src/services/refreshSessionService');
const { sequelize, User, Friend } = require('../../db/models');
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

test('PATCH /friends/:friendshipId/accept → 404 для постороннего', async () => {
  let sender;
  let receiver;
  let stranger;
  let token;
  let friendship;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    friendship = await Friend.create({
      userId: sender.id,
      friendId: receiver.id,
      status: 'pending',
    });

    const response = await fetch(
      `${baseUrl}/api/friends/${friendship.id}/accept`,
      { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(response.status, 404);
  } finally {
    await destroyRecords([friendship, sender, receiver, stranger]);
  }
});

test('PATCH /friends//:friendshipId/accept → 404 для blocked (не превращается в дружбу)', async () => {
  let blocker;
  let blocked;
  let token;
  let friendship;

  try {
    blocker = await createUser('blocker');
    blocked = await createUser('blocked');
    token = await signToken(blocked);
    friendship = await Friend.create({
      userId: blocker.id,
      friendId: blocked.id,
      status: 'blocked',
    });

    const response = await fetch(
      `${baseUrl}/api/friends/${friendship.id}/accept`,
      { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(response.status, 404);

    // Статус в БД не изменился.
    const fresh = await Friend.findByPk(friendship.id);
    assert.equal(fresh.status, 'blocked');
  } finally {
    await destroyRecords([friendship, blocker, blocked]);
  }
});

test('PATCH /friends/:friendshipId/accept → 200 для pending получателем', async () => {
  let sender;
  let receiver;
  let token;
  let friendship;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');
    token = await signToken(receiver);
    friendship = await Friend.create({
      userId: sender.id,
      friendId: receiver.id,
      status: 'pending',
    });

    const response = await fetch(
      `${baseUrl}/api/friends/${friendship.id}/accept`,
      { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(response.status, 200);
    const fresh = await Friend.findByPk(friendship.id);
    assert.equal(fresh.status, 'accepted');
  } finally {
    await destroyRecords([friendship, sender, receiver]);
  }
});

test('DELETE /friends/:friendshipId/reject → 404 для постороннего (запись не удалена)', async () => {
  let a;
  let b;
  let stranger;
  let token;
  let friendship;

  try {
    a = await createUser('a');
    b = await createUser('b');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    friendship = await Friend.create({
      userId: a.id,
      friendId: b.id,
      status: 'accepted',
    });

    const response = await fetch(
      `${baseUrl}/api/friends/${friendship.id}/reject`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(response.status, 404);

    // Запись на месте.
    const fresh = await Friend.findByPk(friendship.id);
    assert.ok(fresh);
  } finally {
    await destroyRecords([friendship, a, b, stranger]);
  }
});

test('DELETE /friends/:friendshipId/reject → 404 для blocked от заблокированного', async () => {
  let blocker;
  let blocked;
  let token;
  let friendship;

  try {
    blocker = await createUser('blocker');
    blocked = await createUser('blocked');
    token = await signToken(blocked);
    friendship = await Friend.create({
      userId: blocker.id,
      friendId: blocked.id,
      status: 'blocked',
    });

    const response = await fetch(
      `${baseUrl}/api/friends/${friendship.id}/reject`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(response.status, 404);
    const fresh = await Friend.findByPk(friendship.id);
    assert.ok(fresh, 'Заблокированный не может снять блокировку');
  } finally {
    await destroyRecords([friendship, blocker, blocked]);
  }
});

test('DELETE /friends/:friendshipId/reject → 200 для blocked от инициатора', async () => {
  let blocker;
  let blocked;
  let friendship;

  try {
    blocker = await createUser('blocker');
    blocked = await createUser('blocked');
    const token = await signToken(blocker);

    friendship = await Friend.create({
      userId: blocker.id,
      friendId: blocked.id,
      status: 'blocked',
    });

    const response = await fetch(
      `${baseUrl}/api/friends/${friendship.id}/reject`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(response.status, 200);
    const fresh = await Friend.findByPk(friendship.id);
    assert.equal(fresh, null);
  } finally {
    await destroyRecords([friendship, blocker, blocked]);
  }
});

test('GET /friends/with-friendship-status скрывает поля приватного профиля для не-друга', async () => {
  let owner;
  let stranger;

  try {
    owner = await User.create({
      name: `private-owner-${randomUUID()}`,
      email: createTestEmail(),
      passwordHash: await bcrypt.hash('test-password', 4),
      isPublic: false,
      address: 'secret address',
      job: 'secret job',
      status: 'secret status',
      birthDate: '2000-01-01',
    });
    stranger = await createUser('stranger');
    const token = await signToken(stranger);

    const response = await fetch(
      `${baseUrl}/api/friends/with-friendship-status?page=1&limit=100&q=private-owner`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(response.status, 200);
    const body = await response.json();

    const found = body.users.find((u) => u.id === owner.id);
    assert.ok(found, 'Владелец должен быть в выдаче');
    assert.equal(found.name, owner.name);
    assert.equal(found.avatarUrl, owner.avatarUrl);
    assert.equal(found.address, undefined);
    assert.equal(found.job, undefined);
    assert.equal(found.status, undefined);
    assert.equal(found.birthDate, undefined);
    assert.equal(found.isPublic, undefined);
  } finally {
    await destroyRecords([owner, stranger]);
  }
});

test('GET /friends/with-friendship-status показывает поля приватного профиля другу', async () => {
  let owner;
  let friend;
  let friendship;

  try {
    owner = await User.create({
      name: `private-owner-${randomUUID()}`,
      email: createTestEmail(),
      passwordHash: await bcrypt.hash('test-password', 4),
      isPublic: false,
      address: 'friend-visible address',
      job: 'friend-visible job',
    });
    friend = await createUser('friend');
    const token = await signToken(friend);

    friendship = await Friend.create({
      userId: owner.id,
      friendId: friend.id,
      status: 'accepted',
    });

    const response = await fetch(
      `${baseUrl}/api/friends/with-friendship-status?page=1&limit=100&q=private-owner`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(response.status, 200);
    const body = await response.json();

    const found = body.users.find((u) => u.id === owner.id);
    assert.ok(found);
    assert.equal(found.address, 'friend-visible address');
    assert.equal(found.job, 'friend-visible job');
    assert.equal(found.isPublic, false);
  } finally {
    await destroyRecords([friendship, owner, friend]);
  }
});

test('Взаимные блокировки независимы', async () => {
  let a;
  let b;

  try {
    a = await createUser('block-a');
    b = await createUser('block-b');

    const tokenA = await signToken(a);
    const tokenB = await signToken(b);

    // Дружба первоначально записана в обратном направлении.
    await Friend.create({
      userId: b.id,
      friendId: a.id,
      status: 'accepted',
    });

    const block = async (token, friendId) => {
      const response = await fetch(`${baseUrl}/api/friends/block`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ friendId }),
      });

      assert.equal(response.status, 200);
      return response.json();
    };

    // A блокирует B.
    const resultA = await block(tokenA, b.id);

    const blockA = await Friend.findOne({
      where: { userId: a.id, friendId: b.id },
    });

    assert.equal(blockA.status, 'blocked');
    assert.equal(resultA.friendshipId, blockA.id);

    // Старая обратная дружба должна исчезнуть.
    assert.equal(
      await Friend.count({
        where: { userId: b.id, friendId: a.id },
      }),
      0
    );

    // B независимо блокирует A.
    const resultB = await block(tokenB, a.id);

    const blockB = await Friend.findOne({
      where: { userId: b.id, friendId: a.id },
    });

    assert.equal(blockB.status, 'blocked');
    assert.equal(resultB.friendshipId, blockB.id);
    assert.notEqual(blockA.id, blockB.id);

    // Для B должна отображаться его собственная блокировка.
    const listResponse = await fetch(
      `${baseUrl}/api/friends/with-friendship-status?` +
        `q=${encodeURIComponent(a.name)}&limit=100`,
      {
        headers: { Authorization: `Bearer ${tokenB}` },
      }
    );

    assert.equal(listResponse.status, 200);

    const list = await listResponse.json();
    const displayedA = list.users.find((user) => user.id === a.id);

    assert.ok(displayedA);
    assert.equal(displayedA.friendshipStatus, 'blocked');
    assert.equal(displayedA.friendshipDirection, 'outgoing');
    assert.equal(displayedA.friendshipId, blockB.id);

    // B снимает только собственную блокировку.
    const unblockResponse = await fetch(
      `${baseUrl}/api/friends/${blockB.id}/reject`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenB}` },
      }
    );

    assert.equal(unblockResponse.status, 200);

    // Блокировка A остаётся действующей.
    const remaining = await Friend.findByPk(blockA.id);

    assert.ok(remaining);
    assert.equal(remaining.status, 'blocked');
    assert.equal(await Friend.findByPk(blockB.id), null);
  } finally {
    await destroyRecords([a, b]);
  }
});

test('Блокировка запрещает просмотр публичного профиля', async () => {
  let a;
  let b;

  try {
    a = await createUser('profile-a');
    b = await createUser('profile-b');

    const tokenA = await signToken(a);
    const tokenB = await signToken(b);

    const getStatus = async (token, userId) => {
      const response = await fetch(
        `${baseUrl}/api/profile/${userId}/with-friendship-status`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      return response.status;
    };

    // Без блокировок публичные профили доступны.
    assert.equal(await getStatus(tokenA, b.id), 200);

    const blockA = await Friend.create({
      userId: a.id,
      friendId: b.id,
      status: 'blocked',
    });

    assert.equal(await getStatus(tokenA, b.id), 404);
    assert.equal(await getStatus(tokenB, a.id), 404);

    const blockB = await Friend.create({
      userId: b.id,
      friendId: a.id,
      status: 'blocked',
    });

    // A снял блокировку, но блокировка B осталась.
    await blockA.destroy();

    assert.equal(await getStatus(tokenA, b.id), 404);
    assert.equal(await getStatus(tokenB, a.id), 404);

    // Обе блокировки сняты.
    await blockB.destroy();

    assert.equal(await getStatus(tokenA, b.id), 200);
    assert.equal(await getStatus(tokenB, a.id), 200);
  } finally {
    await destroyRecords([a, b]);
  }
});
