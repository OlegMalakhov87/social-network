const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');

const app = require('../../src/app');
const { redis } = require('../../src/lib/redis');
const refreshSessionService = require('../../src/services/refreshSessionService');
const { sequelize, User, Post, Message } = require('../../db/models');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Интеграционные тесты разрешены только в socialnet_test');
}

const createTestEmail = () =>
  `test-${randomUUID().replaceAll('-', '')}@example.com`;

const authHeaders = (accessToken) => ({
  Authorization: `Bearer ${accessToken}`,
});

let server;
let baseUrl;
let user;
let token;
let messagePartner;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  user = await User.create({
    name: `pagination-${randomUUID()}`,
    email: createTestEmail(),
    passwordHash: await bcrypt.hash('test-password', 4),
  });

  messagePartner = await User.create({
    name: `pagination-partner-${randomUUID()}`,
    email: createTestEmail(),
    passwordHash: await bcrypt.hash('test-password', 4),
  });

  const { sessionId } = await refreshSessionService.create(user.id);
  token = jwt.sign({ id: user.id, sid: sessionId }, process.env.JWT_SECRET, {
    expiresIn: '15m',
  });

  await Post.create({
    userId: user.id,
    text: 'p1',
    type: 'text',
    isPublic: true,
  });
  await Post.create({
    userId: user.id,
    text: 'p2',
    type: 'text',
    isPublic: true,
  });
  await Post.create({
    userId: user.id,
    text: 'p3',
    type: 'text',
    isPublic: true,
  });

  const baseTime = Date.now();

  for (let i = 0; i < 3; i++) {
    await Message.create({
      senderId: user.id,
      receiverId: messagePartner.id,
      content: `pagination-message-${i + 1}`,
      isRead: false,
      isEdited: false,
      deletedBySender: false,
      deletedByReceiver: false,
      createdAt: new Date(baseTime + i * 1000),
      updatedAt: new Date(baseTime + i * 1000),
    });
  }
});

after(async () => {
  try {
    if (user && messagePartner) {
      await Message.destroy({
        where: {
          senderId: user.id,
          receiverId: messagePartner.id,
        },
      });
    }

    if (user) {
      await Post.destroy({ where: { userId: user.id } });
    }

    if (messagePartner) {
      await messagePartner.destroy();
    }

    if (user) {
      await user.destroy();
    }
  } finally {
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
  }
});

test('GET /posts/:id без page/limit → 200, дефолты применены', async () => {
  const response = await fetch(`${baseUrl}/api/posts/${user.id}`, {
    headers: authHeaders(token),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.pagination.currentPage, 1);
  assert.ok(body.posts.length > 0);
});

test('GET /posts/:id?page=abc → 400', async () => {
  const response = await fetch(`${baseUrl}/api/posts/${user.id}?page=abc`, {
    headers: authHeaders(token),
  });
  assert.equal(response.status, 400);
});

test('GET /posts/:id?limit=0 → 400', async () => {
  const response = await fetch(`${baseUrl}/api/posts/${user.id}?limit=0`, {
    headers: authHeaders(token),
  });
  assert.equal(response.status, 400);
});

test('GET /posts/:id?limit=100000000 → 400', async () => {
  const response = await fetch(
    `${baseUrl}/api/posts/${user.id}?limit=100000000`,
    {
      headers: authHeaders(token),
    }
  );
  assert.equal(response.status, 400);
});

test('GET /posts/:id?page=2&limit=2 → 200, нормализовано в числа', async () => {
  const response = await fetch(
    `${baseUrl}/api/posts/${user.id}?page=2&limit=2`,
    {
      headers: authHeaders(token),
    }
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.pagination.currentPage, 2);
  assert.ok(body.posts.length <= 2);
});

test('GET /messages/dialogs без параметров → 200, page = 1', async () => {
  const response = await fetch(`${baseUrl}/api/messages/dialogs`, {
    headers: authHeaders(token),
  });

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.pagination.currentPage, 1);
  assert.ok(body.dialogs.length >= 1);
});

test('GET /messages/conversation/:partnerId без параметров → 200, page = 1', async () => {
  const response = await fetch(
    `${baseUrl}/api/messages/conversation/${messagePartner.id}`,
    {
      headers: authHeaders(token),
    }
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.pagination.currentPage, 1);
  assert.equal(body.messages.length, 3);
});

test('GET /messages/dialogs?page=abc → 400', async () => {
  const response = await fetch(`${baseUrl}/api/messages/dialogs?page=abc`, {
    headers: authHeaders(token),
  });

  assert.equal(response.status, 400);
});

test('GET /messages/conversation/:partnerId?page=0 → 400', async () => {
  const response = await fetch(
    `${baseUrl}/api/messages/conversation/${messagePartner.id}?page=0`,
    {
      headers: authHeaders(token),
    }
  );

  assert.equal(response.status, 400);
});

test('GET /messages/dialogs?limit=101 → 400', async () => {
  const response = await fetch(`${baseUrl}/api/messages/dialogs?limit=101`, {
    headers: authHeaders(token),
  });

  assert.equal(response.status, 400);
});

test('GET /messages/conversation/:partnerId?limit=0 → 400', async () => {
  const response = await fetch(
    `${baseUrl}/api/messages/conversation/${messagePartner.id}?limit=0`,
    {
      headers: authHeaders(token),
    }
  );

  assert.equal(response.status, 400);
});

test('GET /messages/conversation/:partnerId?page=2&limit=2 → 200, одно сообщение на второй странице', async () => {
  const response = await fetch(
    `${baseUrl}/api/messages/conversation/${messagePartner.id}?page=2&limit=2`,
    {
      headers: authHeaders(token),
    }
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.pagination.currentPage, 2);
  assert.equal(body.pagination.totalMessages, 3);
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].content, 'pagination-message-1');
});
