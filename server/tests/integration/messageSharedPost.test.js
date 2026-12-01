const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const { sequelize, User, Post, Message } = require('../../db/models');
const messageService = require('../../src/services/messageService');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Требуется тестовая БД socialnet_test');
}

after(async () => {
  await sequelize.close();
});

/**
 * Создаёт пользователя для интеграционного теста.
 *
 * @param {string} name - Префикс имени пользователя
 * @returns {Promise<Object>} Созданный пользователь.
 */
const createUser = async (name) => {
  const id = randomUUID().replaceAll('-', '');

  return User.create({
    name: `${name}-${id}`,
    email: `${id}@example.com`,
    passwordHash: await bcrypt.hash('test-password', 4),
  });
};

test('Пересылка публичного поста использует данные сервера', async () => {
  const sender = await createUser('sender');
  const receiver = await createUser('receiver');

  const post = await Post.create({
    userId: sender.id,
    text: 'Настоящий текст поста',
    type: 'text',
    isPublic: true,
  });

  let messageId;

  try {
    const forgedContent = JSON.stringify({
      type: 'post',
      id: post.id,
      text: 'Подменённый текст',
      mediaUrl: 'https://example.com/fake.jpg',
      author: {
        id: 9999,
        name: 'Поддельный автор',
      },
    });

    const result = await messageService.sendMessage(
      sender.id,
      receiver.id,
      forgedContent
    );

    messageId = result.message.id;

    const sharedPost = JSON.parse(result.message.content);

    assert.equal(sharedPost.id, post.id);
    assert.equal(sharedPost.type, 'post');
    assert.equal(sharedPost.text, post.text);
    assert.equal(sharedPost.author.id, sender.id);
    assert.equal(sharedPost.author.name, sender.name);
    assert.equal(sharedPost.mediaUrl, null);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }

    await post.destroy();
    await sender.destroy();
    await receiver.destroy();
  }
});

test('Приватный пост нельзя переслать через API', async () => {
  const sender = await createUser('sender');
  const receiver = await createUser('receiver');

  const post = await Post.create({
    userId: sender.id,
    text: 'Приватный пост',
    type: 'text',
    isPublic: false,
  });

  try {
    const content = JSON.stringify({
      type: 'post',
      id: post.id,
    });

    await assert.rejects(
      () => messageService.sendMessage(sender.id, receiver.id, content),
      (error) => error.statusCode === 404 && error.code === 'POST_NOT_FOUND'
    );

    const messagesCount = await Message.count({
      where: {
        senderId: sender.id,
        receiverId: receiver.id,
      },
    });

    assert.equal(messagesCount, 0);
  } finally {
    await post.destroy();
    await sender.destroy();
    await receiver.destroy();
  }
});

test('Обычное сообщение сохраняется без изменений', async () => {
  const sender = await createUser('sender');
  const receiver = await createUser('receiver');

  let messageId;

  try {
    const result = await messageService.sendMessage(
      sender.id,
      receiver.id,
      'Привет! Как дела?'
    );

    messageId = result.message.id;

    assert.equal(result.message.content, 'Привет! Как дела?');
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }

    await sender.destroy();
    await receiver.destroy();
  }
});
