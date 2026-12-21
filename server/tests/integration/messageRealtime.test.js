
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const { Op } = require('sequelize');

const websocket = require('../../src/websocket');

const notifications = [];
const originalNotifyUser = websocket.notifyUser;

// Подменяет доставку WebSocket для проверки событий контроллера.
websocket.notifyUser = async (userId, payload) => {
  // Имитирует сериализацию данных перед отправкой через WebSocket.
  notifications.push({
    userId,
    payload: JSON.parse(JSON.stringify(payload)),
  });
};

const app = require('../../src/app');
const { redis } = require('../../src/lib/redis');
const refreshSessionService = require('../../src/services/refreshSessionService');

const {
  sequelize,
  User,
  Message,
  RefreshSession,
} = require('../../db/models');

const { destroyRecords } = require('../helpers/cleanup');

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

/**
 * Создаёт тестового пользователя.
 *
 * @param {string} name - Имя пользователя
 * @returns {Promise<User>} Созданный пользователь
 */
const createUser = async (name) =>
  User.create({
    name: `${name}-${randomUUID()}`,
    email: createTestEmail(),
    passwordHash: await bcrypt.hash('test-password', 4),
  });

/**
 * Создаёт маркер доступа пользователя.
 *
 * @param {User} user - Пользователь
 * @returns {Promise<string>} JWT
 */
const createToken = async (user) => {
  const { sessionId } = await refreshSessionService.create(user.id);

  return jwt.sign(
    { id: user.id, sid: sessionId },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );
};

/**
 * Создаёт тестовое сообщение.
 *
 * @param {number} senderId - Отправитель
 * @param {number} receiverId - Получатель
 * @returns {Promise<Message>} Созданное сообщение
 */
const createMessage = (senderId, receiverId) =>
  Message.create({
    senderId,
    receiverId,
    content: 'Тестовое сообщение',
    isRead: false,
    isEdited: false,
    deletedBySender: false,
    deletedByReceiver: false,
  });

/**
 * Удаляет тестовые данные.
 *
 * @param {Array<User|undefined>} users - Пользователи
 * @returns {Promise<void>}
 */
const cleanupUsers = async (users) => {
  const userIds = users.filter(Boolean).map((user) => user.id);

  if (userIds.length === 0) return;

  await Message.destroy({
    where: {
      [Op.or]: [
        { senderId: { [Op.in]: userIds } },
        { receiverId: { [Op.in]: userIds } },
      ],
    },
  });

  await RefreshSession.destroy({
    where: {
      userId: { [Op.in]: userIds },
    },
  });

  await destroyRecords([...users].reverse());
};

/**
 * Отправляет PATCH-запрос.
 *
 * @param {string} path - Путь запроса
 * @param {string} token - JWT
 * @returns {Promise<Response>} HTTP-ответ
 */
const patch = (path, token, body) =>
  fetch(`${baseUrl}${path}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

before(async () => {
  await redis.ping();

  server = app.listen(0);

  await new Promise((resolve) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
  });

  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  notifications.length = 0;
});

after(async () => {
  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) return reject(error);
          resolve();
        });
      });
    }
  } finally {
    websocket.notifyUser = originalNotifyUser;
    redis.disconnect();
    await sequelize.close();
  }
});

test('изменение сообщения уведомляет обоих участников', async () => {
  let sender;
  let receiver;

  try {
    sender = await createUser('realtime-sender');
    receiver = await createUser('realtime-receiver');

    const token = await createToken(sender);
    const message = await createMessage(sender.id, receiver.id);

    const response = await patch(
      `/api/messages/${message.id}/edit`,
      token,
      { content: 'Обновлённый текст' }
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(notifications.length, 2);

    for (const userId of [sender.id, receiver.id]) {
      const notification = notifications.find(
        (item) => item.userId === userId
      );

      assert.ok(notification);

      assert.equal(notification.payload.type, 'message_updated');
      assert.deepEqual(notification.payload.data, body.message);
    }
  } finally {
    await cleanupUsers([sender, receiver]);
  }
});

test('скрытие сообщения уведомляет только инициатора', async () => {
  let sender;
  let receiver;

  try {
    sender = await createUser('realtime-sender');
    receiver = await createUser('realtime-receiver');

    const token = await createToken(receiver);
    const message = await createMessage(sender.id, receiver.id);

    const response = await patch(
      `/api/messages/${message.id}/hide`,
      token
    );

    assert.equal(response.status, 200);
    await response.json();

    assert.deepEqual(notifications, [
      {
        userId: receiver.id,
        payload: {
          type: 'message_hidden',
          data: {
            messageId: message.id,
          },
        },
      },
    ]);
  } finally {
    await cleanupUsers([sender, receiver]);
  }
});

test('очистка переписки уведомляет только инициатора', async () => {
  let sender;
  let receiver;

  try {
    sender = await createUser('realtime-sender');
    receiver = await createUser('realtime-receiver');

    const token = await createToken(sender);

    await createMessage(sender.id, receiver.id);
    await createMessage(receiver.id, sender.id);

    const response = await patch(
      `/api/messages/clear/${receiver.id}`,
      token
    );

    assert.equal(response.status, 200);
    await response.json();

    assert.deepEqual(notifications, [
      {
        userId: sender.id,
        payload: {
          type: 'chat_cleared',
          data: {
            partnerId: receiver.id,
          },
        },
      },
    ]);
  } finally {
    await cleanupUsers([sender, receiver]);
  }
});
