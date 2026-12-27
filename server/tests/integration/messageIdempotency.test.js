const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const { sequelize, User, Message } = require('../../db/models');
const messageService = require('../../src/services/messageService');

const {
  destroyByIds,
  destroyRecords,
  runCleanup,
} = require('../helpers/cleanup');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Требуется тестовая БД socialnet_test');
}

after(async () => {
  await sequelize.close();
});

const createUser = async (name) => {
  const id = randomUUID().replaceAll('-', '');

  return User.create({
    name: `${name}-${id}`,
    email: `${id}@example.com`,
    passwordHash: await bcrypt.hash('test-password', 4),
  });
};

test('Повторный запрос возвращает ранее созданное сообщение', async () => {
  let sender;
  let receiver;
  const messageIds = [];

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');

    const clientRequestId = randomUUID();
    const content = 'Тестовое сообщение';

    const first = await messageService.sendMessage(
      sender.id,
      receiver.id,
      content,
      clientRequestId
    );

    const retry = await messageService.sendMessage(
      sender.id,
      receiver.id,
      content,
      clientRequestId
    );

    messageIds.push(first.message.id);

    assert.equal(first.created, true);
    assert.equal(retry.created, false);
    assert.equal(retry.message.id, first.message.id);

    const count = await Message.count({
      where: {
        senderId: sender.id,
        clientRequestId,
      },
    });

    assert.equal(count, 1);
  } finally {
    await runCleanup([
      () => destroyByIds(Message, messageIds),
      () => destroyRecords([sender, receiver]),
    ]);
  }
});

test('Повторное использование идентификатора с другим содержимым запрещено', async () => {
  let sender;
  let receiver;
  let messageId;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');

    const clientRequestId = randomUUID();

    const first = await messageService.sendMessage(
      sender.id,
      receiver.id,
      'Первое сообщение',
      clientRequestId
    );

    messageId = first.message.id;

    await assert.rejects(
      () =>
        messageService.sendMessage(
          sender.id,
          receiver.id,
          'Другое сообщение',
          clientRequestId
        ),
      (error) =>
        error.statusCode === 409 && error.code === 'IDEMPOTENCY_KEY_REUSED'
    );

    const count = await Message.count({
      where: {
        senderId: sender.id,
        clientRequestId,
      },
    });

    assert.equal(count, 1);
  } finally {
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([sender, receiver]),
    ]);
  }
});

test('Повторное использование идентификатора для другого получателя запрещено', async () => {
  let sender;
  let receiverA;
  let receiverB;
  let messageId;

  try {
    sender = await createUser('sender');
    receiverA = await createUser('receiver-a');
    receiverB = await createUser('receiver-b');

    const clientRequestId = randomUUID();
    const content = 'Тестовое сообщение';

    const first = await messageService.sendMessage(
      sender.id,
      receiverA.id,
      content,
      clientRequestId
    );

    messageId = first.message.id;

    await assert.rejects(
      () =>
        messageService.sendMessage(
          sender.id,
          receiverB.id,
          content,
          clientRequestId
        ),
      (error) =>
        error.statusCode === 409 && error.code === 'IDEMPOTENCY_KEY_REUSED'
    );
  } finally {
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([sender, receiverA, receiverB]),
    ]);
  }
});

test('Одновременные одинаковые запросы создают только одно сообщение', async () => {
  let sender;
  let receiver;
  const messageIds = [];

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');

    const clientRequestId = randomUUID();
    const content = 'Параллельный запрос';

    const results = await Promise.all([
      messageService.sendMessage(
        sender.id,
        receiver.id,
        content,
        clientRequestId
      ),
      messageService.sendMessage(
        sender.id,
        receiver.id,
        content,
        clientRequestId
      ),
    ]);

    messageIds.push(results[0].message.id);

    assert.equal(results[0].message.id, results[1].message.id);

    assert.equal(results.filter((result) => result.created).length, 1);

    const count = await Message.count({
      where: {
        senderId: sender.id,
        clientRequestId,
      },
    });

    assert.equal(count, 1);
  } finally {
    await runCleanup([
      () => destroyByIds(Message, messageIds),
      () => destroyRecords([sender, receiver]),
    ]);
  }
});

test('Обычная отправка без clientRequestId продолжает работать', async () => {
  let sender;
  let receiver;
  const messageIds = [];

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');

    const first = await messageService.sendMessage(
      sender.id,
      receiver.id,
      'Первое сообщение'
    );

    const second = await messageService.sendMessage(
      sender.id,
      receiver.id,
      'Второе сообщение'
    );

    messageIds.push(first.message.id, second.message.id);

    assert.notEqual(first.message.id, second.message.id);
    assert.equal(first.created, true);
    assert.equal(second.created, true);
  } finally {
    await runCleanup([
      () => destroyByIds(Message, messageIds),
      () => destroyRecords([sender, receiver]),
    ]);
  }
});
