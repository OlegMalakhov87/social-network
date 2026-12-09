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

test('Счётчик не зависит от автора последнего сообщения', async () => {
  let alex;
  let maria;
  const messages = [];

  try {
    alex = await createUser('alex');
    maria = await createUser('maria');
    const baseTime = Date.now() - 180000;

    for (let i = 0; i < 2; i++) {
      const message = await Message.create({
        senderId: maria.id,
        receiverId: alex.id,
        content: `Входящее ${i + 1}`,
        createdAt: new Date(baseTime + i * 60000),
      });

      messages.push(message);
    }

    const outgoing = await Message.create({
      senderId: alex.id,
      receiverId: maria.id,
      content: 'Ответ Алексея',
      createdAt: new Date(baseTime + 120000),
    });

    messages.push(outgoing);

    const getDialog = async () => {
      const { dialogs } = await messageService.getDialogs({
        currentUserId: alex.id,
        page: 1,
        limit: 30,
      });

      return dialogs.find((dialog) => dialog.user.id === maria.id);
    };

    const dialog = await getDialog();

    assert.ok(dialog);
    assert.equal(dialog.lastMessage.isOwn, true);
    assert.equal(dialog.unreadCount, 2);

    await Message.update(
      { isRead: true },
      { where: { id: messages.slice(0, 2).map((m) => m.id) } }
    );

    const updatedDialog = await getDialog();

    assert.equal(updatedDialog.unreadCount, 0);
  } finally {
    await runCleanup([
      () => destroyByIds(Message, messages.map((message) => message.id)),
      () => destroyRecords([alex, maria]),
    ]);
  }
});
