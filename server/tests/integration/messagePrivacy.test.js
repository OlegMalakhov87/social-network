const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');

const app = require('../../src/app');
const { redis } = require('../../src/lib/redis');
const refreshSessionService = require('../../src/services/refreshSessionService');
const { sequelize, User, Message, Friend } = require('../../db/models');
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

test('GET /messages/:id/shared → 200 для отправителя', async () => {
  let sender;
  let receiver;
  let token;
  let msg;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');
    token = await signToken(sender);
    msg = await Message.create({
      senderId: sender.id,
      receiverId: receiver.id,
      content: 'private message',
      isRead: false,
      isEdited: false,
      deletedBySender: false,
      deletedByReceiver: false,
    });

    const response = await fetch(`${baseUrl}/api/messages/${msg.id}/shared`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.message.content, 'private message');
  } finally {
    await destroyRecords([sender, receiver, msg]);
  }
});

test('GET /messages/:id/shared → 200 для получателя', async () => {
  let sender;
  let receiver;
  let token;
  let msg;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');
    token = await signToken(receiver);
    msg = await Message.create({
      senderId: sender.id,
      receiverId: receiver.id,
      content: 'private message',
      isRead: false,
      isEdited: false,
      deletedBySender: false,
      deletedByReceiver: false,
    });

    const response = await fetch(`${baseUrl}/api/messages/${msg.id}/shared`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
  } finally {
    await destroyRecords([sender, receiver, msg]);
  }
});

test('GET /messages/:id/shared → 404 для постороннего', async () => {
  let sender;
  let receiver;
  let stranger;
  let token;
  let msg;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    msg = await Message.create({
      senderId: sender.id,
      receiverId: receiver.id,
      content: 'private message',
      isRead: false,
      isEdited: false,
      deletedBySender: false,
      deletedByReceiver: false,
    });

    const response = await fetch(`${baseUrl}/api/messages/${msg.id}/shared`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.code, 'MESSAGE_NOT_FOUND');
  } finally {
    await destroyRecords([sender, receiver, stranger, msg]);
  }
});

test('PATCH /messages/:id/hide → 404 для постороннего', async () => {
  let sender;
  let receiver;
  let stranger;
  let token;
  let msg;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    msg = await Message.create({
      senderId: sender.id,
      receiverId: receiver.id,
      content: 'private message',
      isRead: false,
      isEdited: false,
      deletedBySender: false,
      deletedByReceiver: false,
    });

    const response = await fetch(`${baseUrl}/api/messages/${msg.id}/hide`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.code, 'MESSAGE_NOT_FOUND');

    const fresh = await Message.findByPk(msg.id);
    assert.equal(fresh.deletedBySender, false);
    assert.equal(fresh.deletedByReceiver, false);
  } finally {
    await destroyRecords([sender, receiver, msg, stranger]);
  }
});

test('PATCH /messages/:id/hide → 200 для получателя, ставит deletedByReceiver', async () => {
  let sender;
  let receiver;
  let token;
  let msg;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');
    token = await signToken(receiver);
    msg = await Message.create({
      senderId: sender.id,
      receiverId: receiver.id,
      content: 'private message',
      isRead: false,
      isEdited: false,
      deletedBySender: false,
      deletedByReceiver: false,
    });

    const response = await fetch(`${baseUrl}/api/messages/${msg.id}/hide`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);

    const fresh = await Message.findByPk(msg.id);
    assert.equal(fresh.deletedBySender, false);
    assert.equal(fresh.deletedByReceiver, true);
  } finally {
    await destroyRecords([sender, receiver, msg]);
  }
});

test('GET /messages/:id/shared → 404 для скрытого сообщения', async () => {
  let sender;
  let receiver;
  let token;
  let msg;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');
    token = await signToken(receiver);
    msg = await Message.create({
      senderId: sender.id,
      receiverId: receiver.id,
      content: 'hidden message',
      isRead: false,
      isEdited: false,
      deletedBySender: false,
      deletedByReceiver: true,
    });

    const response = await fetch(`${baseUrl}/api/messages/${msg.id}/shared`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.code, 'MESSAGE_NOT_FOUND');
  } finally {
    await destroyRecords([sender, receiver, msg]);
  }
});

const blockCases = [
  ['отправитель', 'sender'],
  ['получатель', 'receiver'],
];

for (const [roleLabel, blocker] of blockCases) {
  test(`POST /messages/send → 403, если блокировку установил ${roleLabel}`, async () => {
    let sender;
    let receiver;
    let relationship;

    try {
      sender = await createUser('sender');
      receiver = await createUser('receiver');

      relationship = await Friend.create({
        userId: blocker === 'sender' ? sender.id : receiver.id,
        friendId: blocker === 'sender' ? receiver.id : sender.id,
        status: 'blocked',
      });

      const token = await signToken(sender);

      const response = await fetch(`${baseUrl}/api/messages/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          receiverId: receiver.id,
          content: 'Тестовое сообщение',
        }),
      });

      assert.equal(response.status, 403);

      const body = await response.json();

      assert.equal(body.code, 'MESSAGE_FORBIDDEN');

      const count = await Message.count({
        where: {
          senderId: sender.id,
          receiverId: receiver.id,
        },
      });

      assert.equal(count, 0);
    } finally {
      await destroyRecords([sender, receiver, relationship]);
    }
  });
}
