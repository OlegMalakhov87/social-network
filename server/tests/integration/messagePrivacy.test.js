const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');

const app = require('../../src/app');
const { redis } = require('../../src/lib/redis');
const refreshSessionService = require('../../src/services/refreshSessionService');
const { sequelize, User, Message, Friend } = require('../../db/models');
const { destroyRecords, runCleanup } = require('../../tests/helpers/cleanup');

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

test('POST /messages/send ограничивает частоту отправки одной паре', async () => {
  let sender;
  let receiver;
  let otherReceiver;
  let otherSender;

  try {
    sender = await createUser('limit-sender');
    receiver = await createUser('limit-receiver');
    otherReceiver = await createUser('limit-other-receiver');
    otherSender = await createUser('limit-other-sender');

    const senderToken = await signToken(sender);
    const otherSenderToken = await signToken(otherSender);

    /**
     * Отправляет сообщение через HTTP API.
     *
     * @param {string} token - Маркер доступа
     * @param {number} receiverId - Идентификатор получателя
     * @returns {Promise<Response>} HTTP-ответ
     */
    const send = (token, receiverId) =>
      fetch(`${baseUrl}/api/messages/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          receiverId,
          content: 'Тестовое сообщение',
        }),
      });

    // Первые 20 сообщений одному получателю разрешены.
    for (let i = 0; i < 20; i++) {
      const response = await send(senderToken, receiver.id);

      assert.equal(response.status, 201);
      await response.json();
    }

    // Следующая попытка превышает лимит пары.
    const rejectedResponse = await send(senderToken, receiver.id);

    assert.equal(rejectedResponse.status, 429);

    const rejectedBody = await rejectedResponse.json();

    assert.equal(rejectedBody.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(rejectedResponse.headers.get('retry-after'));

    // Отклонённая попытка не создаёт сообщение.
    const count = await Message.count({
      where: {
        senderId: sender.id,
        receiverId: receiver.id,
      },
    });

    assert.equal(count, 20);

    // Тот же отправитель может написать другому получателю.
    const otherReceiverResponse = await send(senderToken, otherReceiver.id);

    assert.equal(otherReceiverResponse.status, 201);
    await otherReceiverResponse.json();

    // Другой отправитель может написать первому получателю.
    const otherSenderResponse = await send(otherSenderToken, receiver.id);

    assert.equal(otherSenderResponse.status, 201);
    await otherSenderResponse.json();
  } finally {
    await runCleanup([
      async () => {
        const senderIds = [sender?.id, otherSender?.id].filter(Boolean);

        if (senderIds.length > 0) {
          await Message.destroy({
            where: { senderId: senderIds },
          });
        }
      },
      () => destroyRecords([sender, receiver, otherReceiver, otherSender]),
    ]);
  }
});

test('POST /messages/send ограничивает общее число сообщений отправителя', async () => {
  let sender;
  const receivers = [];

  try {
    sender = await createUser('global-limit-sender');

    for (let i = 0; i < 4; i++) {
      receivers.push(await createUser(`global-limit-receiver-${i}`));
    }

    const token = await signToken(sender);

    const send = (receiverId) =>
      fetch(`${baseUrl}/api/messages/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          receiverId,
          content: 'Тестовое сообщение',
        }),
      });

    // Распределяет 60 сообщений между тремя получателями.
    for (const receiver of receivers.slice(0, 3)) {
      for (let i = 0; i < 20; i++) {
        const response = await send(receiver.id);

        assert.equal(response.status, 201);
        await response.arrayBuffer();
      }
    }

    // Четвёртый получатель ещё не достиг лимита пары,
    // поэтому отказ должен исходить от общего ограничителя.
    const rejectedResponse = await send(receivers[3].id);

    assert.equal(rejectedResponse.status, 429);

    const body = await rejectedResponse.json();

    assert.equal(body.code, 'RATE_LIMIT_EXCEEDED');

    // Проверяет, что отклонённое сообщение не сохранено.
    const count = await Message.count({
      where: { senderId: sender.id },
    });

    assert.equal(count, 60);

    const fourthReceiverCount = await Message.count({
      where: {
        senderId: sender.id,
        receiverId: receivers[3].id,
      },
    });

    assert.equal(fourthReceiverCount, 0);
  } finally {
    await runCleanup([
      async () => {
        if (sender) {
          await Message.destroy({
            where: { senderId: sender.id },
          });
        }
      },
      () => destroyRecords([sender, ...receivers]),
    ]);
  }
});

test('POST /messages/send отклоняет отправку при сбое Redis', async (t) => {
  let sender;
  let receiver;

  try {
    sender = await createUser('redis-error-sender');
    receiver = await createUser('redis-error-receiver');

    const token = await signToken(sender);

    const send = () =>
      fetch(`${baseUrl}/api/messages/send`, {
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

    // Имитирует ошибку выполнения команды Redis.
    const mockedCall = t.mock.method(redis, 'call', async () => {
      throw new Error('Тестовый сбой Redis');
    });

    const rejectedResponse = await send();

    assert.equal(rejectedResponse.status, 500);

    const rejectedBody = await rejectedResponse.json();

    assert.equal(rejectedBody.code, 'INTERNAL_ERROR');
    assert.ok(mockedCall.mock.calls.length > 0);

    // Проверяет, что сообщение не сохранено в PostgreSQL.
    const rejectedCount = await Message.count({
      where: {
        senderId: sender.id,
        receiverId: receiver.id,
      },
    });

    assert.equal(rejectedCount, 0);

    // Восстанавливает настоящий метод Redis.
    mockedCall.mock.restore();

    // Проверяет, что отправка снова работает после восстановления Redis.
    const recoveredResponse = await send();

    assert.equal(recoveredResponse.status, 201);
    await recoveredResponse.arrayBuffer();

    const recoveredCount = await Message.count({
      where: {
        senderId: sender.id,
        receiverId: receiver.id,
      },
    });

    assert.equal(recoveredCount, 1);
  } finally {
    await runCleanup([
      async () => {
        if (sender) {
          await Message.destroy({
            where: { senderId: sender.id },
          });
        }
      },
      () => destroyRecords([sender, receiver]),
    ]);
  }
});
