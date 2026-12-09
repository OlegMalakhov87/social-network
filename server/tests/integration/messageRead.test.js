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

test('Отметка прочтения затрагивает только входящие сообщения', async () => {
  let senderA;
  let senderB;
  let receiver;
  const messages = [];

  try {
    senderA = await createUser('sender-a');
    senderB = await createUser('sender-b');
    receiver = await createUser('receiver');

    const first = await Message.create({
      senderId: senderA.id,
      receiverId: receiver.id,
      content: 'Первое сообщение',
    });

    const second = await Message.create({
      senderId: senderB.id,
      receiverId: receiver.id,
      content: 'Второе сообщение',
    });

    const foreign = await Message.create({
      senderId: senderA.id,
      receiverId: senderB.id,
      content: 'Чужая переписка',
    });

    messages.push(first, second, foreign);

    const result = await messageService.markAsRead(
      receiver.id,
      messages.map((message) => message.id)
    );

    const receipts = new Map(
      result.readReceipts.map(({ senderId, messageIds }) => [
        senderId,
        messageIds,
      ])
    );

    assert.equal(receipts.size, 2);
    assert.deepEqual(receipts.get(senderA.id), [first.id]);
    assert.deepEqual(receipts.get(senderB.id), [second.id]);

    await Promise.all(messages.map((message) => message.reload()));

    assert.equal(first.isRead, true);
    assert.equal(second.isRead, true);
    assert.equal(foreign.isRead, false);

    const repeated = await messageService.markAsRead(receiver.id, [
      first.id,
      second.id,
    ]);

    assert.deepEqual(repeated.readReceipts, []);
  } finally {
    await runCleanup([
      () => destroyByIds(Message, messages.map((message) => message.id)),
      () => destroyRecords([senderA, senderB, receiver]),
    ]);
  }
});
