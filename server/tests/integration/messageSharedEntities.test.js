const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const { sequelize, User, Post, News, Message } = require('../../db/models');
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

test('Пересылка фотографии использует данные Post из БД', async () => {
  const owner = await createUser('photo-owner');
  const sender = await createUser('photo-sender');
  const receiver = await createUser('photo-receiver');

  let photo;
  let messageId;

  try {
    photo = await Post.create({
      userId: owner.id,
      type: 'image',
      text: 'Оригинальная фотография',
      postUrl: '/uploads/real-photo.jpg',
      isPublic: true,
    });

    const forgedContent = JSON.stringify({
      id: photo.id,
      type: 'photo',
      mediaUrl: '/uploads/fake-photo.jpg',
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

    const sharedPhoto = JSON.parse(result.message.content);

    assert.equal(sharedPhoto.type, 'photo');
    assert.equal(sharedPhoto.id, photo.id);
    assert.equal(sharedPhoto.mediaUrl, photo.postUrl);
    assert.equal(sharedPhoto.author.id, owner.id);
    assert.equal(sharedPhoto.author.name, owner.name);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }

    if (photo) await photo.destroy();

    await owner.destroy();
    await sender.destroy();
    await receiver.destroy();
  }
});

test('Приватную фотографию нельзя переслать', async () => {
  const sender = await createUser('photo-sender');
  const receiver = await createUser('photo-receiver');

  const photo = await Post.create({
    userId: sender.id,
    type: 'image',
    text: 'Приватная фотография',
    postUrl: '/uploads/private-photo.jpg',
    isPublic: false,
  });

  try {
    await assert.rejects(
      () =>
        messageService.sendMessage(
          sender.id,
          receiver.id,
          JSON.stringify({
            type: 'photo',
            id: photo.id,
          })
        ),
      (error) => error.statusCode === 404 && error.code === 'POST_NOT_FOUND'
    );
  } finally {
    await photo.destroy();
    await sender.destroy();
    await receiver.destroy();
  }
});

test('Текстовый пост нельзя выдавать за фотографию', async () => {
  const sender = await createUser('sender');
  const receiver = await createUser('receiver');

  const post = await Post.create({
    userId: sender.id,
    type: 'text',
    text: 'Обычный текстовый пост',
    isPublic: true,
  });

  try {
    await assert.rejects(
      () =>
        messageService.sendMessage(
          sender.id,
          receiver.id,
          JSON.stringify({
            type: 'photo',
            id: post.id,
          })
        ),
      (error) => error.statusCode === 404 && error.code === 'POST_NOT_FOUND'
    );
  } finally {
    await post.destroy();
    await sender.destroy();
    await receiver.destroy();
  }
});

test('Пересылка новости использует достоверные данные БД', async () => {
  const owner = await createUser('news-owner');
  const sender = await createUser('news-sender');
  const receiver = await createUser('news-receiver');

  let news;
  let messageId;

  try {
    news = await News.create({
      uploadedBy: owner.id,
      title: 'Оригинальный заголовок',
      text: 'Оригинальный текст новости',
      category: 'general',
      type: 'text',
    });

    const forgedContent = JSON.stringify({
      id: news.id,
      type: 'news',
      title: 'Поддельный заголовок',
      text: 'Поддельный текст',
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

    const sharedNews = JSON.parse(result.message.content);

    assert.equal(sharedNews.type, 'news');
    assert.equal(sharedNews.id, news.id);
    assert.equal(sharedNews.title, news.title);
    assert.equal(sharedNews.text, news.text);
    assert.equal(sharedNews.author.id, owner.id);
    assert.equal(sharedNews.author.name, owner.name);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }

    if (news) await news.destroy();

    await owner.destroy();
    await sender.destroy();
    await receiver.destroy();
  }
});
