const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const {
  sequelize,
  User,
  Post,
  News,
  Message,
  Comment,
  Friend,
  Video,
  Music,
} = require('../../db/models');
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
      (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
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
      (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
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

test('Пересылка комментария использует достоверные данные БД', async () => {
  const author = await createUser('comment-author');
  const sender = await createUser('comment-sender');
  const receiver = await createUser('comment-receiver');

  let post;
  let comment;
  let messageId;

  try {
    post = await Post.create({
      userId: author.id,
      type: 'text',
      text: 'Публичный пост',
      isPublic: true,
    });

    comment = await Comment.create({
      userId: author.id,
      targetType: 'Post',
      targetId: post.id,
      text: 'Настоящий текст комментария',
    });

    const forgedContent = JSON.stringify({
      id: comment.id,
      type: 'comment',
      text: 'Подменённый текст',
      targetId: 9999,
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

    const shared = JSON.parse(result.message.content);

    assert.equal(shared.type, 'comment');
    assert.equal(shared.id, comment.id);
    assert.equal(shared.text, comment.text);
    assert.equal(shared.targetType, 'Post');
    assert.equal(shared.targetId, post.id);
    assert.equal(shared.author.id, author.id);
    assert.equal(shared.author.name, author.name);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }
    if (comment) await comment.destroy();
    if (post) await post.destroy();

    await receiver.destroy();
    await sender.destroy();
    await author.destroy();
  }
});

test('Комментарий приватного поста доступен для пересылки только пользователям с правами', async () => {
  const author = await createUser('comment-author');
  const friend = await createUser('comment-friend');
  const outsider = await createUser('comment-outsider');

  let post;
  let comment;
  let friendship;

  const sentMessageIds = [];

  try {
    post = await Post.create({
      userId: author.id,
      type: 'text',
      text: 'Приватный пост',
      isPublic: false,
    });

    comment = await Comment.create({
      userId: author.id,
      targetType: 'Post',
      targetId: post.id,
      text: 'Комментарий приватного поста',
    });

    const content = JSON.stringify({
      type: 'comment',
      id: comment.id,
    });

    // Пока дружбы нет, получатель не имеет доступа.
    await assert.rejects(
      () => messageService.sendMessage(author.id, friend.id, content),
      (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
    );

    friendship = await Friend.create({
      userId: author.id,
      friendId: friend.id,
      status: 'accepted',
    });

    // Автор может переслать комментарий своему другу.
    const result = await messageService.sendMessage(
      author.id,
      friend.id,
      content
    );

    sentMessageIds.push(result.message.id);

    const shared = JSON.parse(result.message.content);

    assert.equal(shared.type, 'comment');
    assert.equal(shared.id, comment.id);
    assert.equal(shared.text, comment.text);
    assert.equal(shared.targetId, post.id);

    // Друг тоже может переслать комментарий автору.
    const reverseResult = await messageService.sendMessage(
      friend.id,
      author.id,
      content
    );

    sentMessageIds.push(reverseResult.message.id);

    // Друг не может отправить комментарий постороннему.
    await assert.rejects(
      () => messageService.sendMessage(friend.id, outsider.id, content),
      (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
    );

    // Посторонний не может отправить комментарий другу автора.
    await assert.rejects(
      () => messageService.sendMessage(outsider.id, friend.id, content),
      (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
    );

    const unauthorizedCount = await Message.count({
      where: {
        senderId: outsider.id,
        receiverId: friend.id,
      },
    });

    assert.equal(unauthorizedCount, 0);
  } finally {
    if (sentMessageIds.length > 0) {
      await Message.destroy({
        where: { id: sentMessageIds },
      });
    }

    if (friendship) await friendship.destroy();
    if (comment) await comment.destroy();
    if (post) await post.destroy();

    await outsider.destroy();
    await friend.destroy();
    await author.destroy();
  }
});

test('Комментарий новости можно переслать другому пользователю', async () => {
  const author = await createUser('news-comment-author');
  const receiver = await createUser('news-comment-receiver');

  let news;
  let comment;
  let messageId;

  try {
    news = await News.create({
      uploadedBy: author.id,
      title: 'Публичная новость',
      text: 'Текст новости',
      category: 'general',
      type: 'text',
    });

    comment = await Comment.create({
      userId: author.id,
      targetType: 'News',
      targetId: news.id,
      text: 'Комментарий новости',
    });

    const result = await messageService.sendMessage(
      author.id,
      receiver.id,
      JSON.stringify({
        type: 'comment',
        id: comment.id,
      })
    );

    messageId = result.message.id;

    const shared = JSON.parse(result.message.content);

    assert.equal(shared.type, 'comment');
    assert.equal(shared.text, comment.text);
    assert.equal(shared.targetType, 'News');
    assert.equal(shared.targetId, news.id);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }
    if (comment) await comment.destroy();
    if (news) await news.destroy();

    await receiver.destroy();
    await author.destroy();
  }
});

test('Пересылка видео использует данные БД и сохраняет поля плеера', async () => {
  const owner = await createUser('video-owner');
  const sender = await createUser('video-sender');
  const receiver = await createUser('video-receiver');

  let video;
  let messageId;

  try {
    video = await Video.create({
      uploadedBy: owner.id,
      title: 'Оригинальное видео',
      description: 'Описание видео',
      duration: 52,
      size: 4096,
      videoUrl: '/uploads/real-video.mp4',
      thumbnailUrl: '/uploads/real-thumbnail.jpg',
      previewUrl: '/uploads/real-preview.mp4',
      category: 'general',
      isPublic: true,
    });

    const forgedContent = JSON.stringify({
      type: 'video',
      id: video.id,
      title: 'Поддельное название',
      mediaUrl: '/uploads/fake-video.mp4',
      videoUrl: '/uploads/fake-video.mp4',
      author: { id: 9999, name: 'Поддельный автор' },
    });

    const result = await messageService.sendMessage(
      sender.id,
      receiver.id,
      forgedContent
    );

    messageId = result.message.id;

    const shared = JSON.parse(result.message.content);

    assert.equal(shared.type, 'video');
    assert.equal(shared.mediaType, 'video');
    assert.equal(shared.title, video.title);
    assert.equal(shared.videoUrl, video.videoUrl);
    assert.equal(shared.mediaUrl, video.videoUrl);
    assert.equal(shared.thumbnailUrl, video.thumbnailUrl);
    assert.equal(shared.previewUrl, video.previewUrl);
    assert.equal(shared.duration, video.duration);
    assert.equal(shared.author.id, owner.id);
    assert.equal(shared.author.name, owner.name);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }
    if (video) await video.destroy();

    await receiver.destroy();
    await sender.destroy();
    await owner.destroy();
  }
});

test('Пересылка трека сохраняет данные для аудиоплеера', async () => {
  const owner = await createUser('track-owner');
  const sender = await createUser('track-sender');
  const receiver = await createUser('track-receiver');

  let track;
  let messageId;

  try {
    track = await Music.create({
      uploadedBy: owner.id,
      title: 'Оригинальный трек',
      artist: 'Тестовый исполнитель',
      description: 'Описание трека',
      duration: 180,
      size: 4096,
      audioUrl: '/uploads/real-track.mp3',
      coverUrl: '/uploads/real-cover.jpg',
      category: 'general',
      isPublic: true,
    });

    const forgedContent = JSON.stringify({
      type: 'track',
      id: track.id,
      title: 'Поддельный трек',
      artist: 'Другой исполнитель',
      audioUrl: '/uploads/fake-track.mp3',
      mediaUrl: '/uploads/fake-track.mp3',
    });

    const result = await messageService.sendMessage(
      sender.id,
      receiver.id,
      forgedContent
    );

    messageId = result.message.id;

    const shared = JSON.parse(result.message.content);

    assert.equal(shared.type, 'track');
    assert.equal(shared.mediaType, 'audio');
    assert.equal(shared.title, track.title);
    assert.equal(shared.artist, track.artist);
    assert.equal(shared.mediaUrl, track.audioUrl);
    assert.equal(shared.audioUrl, track.audioUrl);
    assert.equal(shared.coverUrl, track.coverUrl);
    assert.equal(shared.duration, track.duration);
    assert.equal(shared.author.id, owner.id);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }
    if (track) await track.destroy();

    await receiver.destroy();
    await sender.destroy();
    await owner.destroy();
  }
});

test('Владелец не может переслать приватные видео и треки постороннему', async () => {
  const sender = await createUser('private-media-owner');
  const receiver = await createUser('private-media-receiver');

  let video;
  let track;

  try {
    video = await Video.create({
      uploadedBy: sender.id,
      title: 'Приватное видео',
      duration: 45,
      size: 4096,
      videoUrl: '/uploads/private-video.mp4',
      thumbnailUrl: '/uploads/private-thumbnail.jpg',
      previewUrl: '/uploads/private-preview.mp4',
      category: 'general',
      isPublic: false,
    });

    track = await Music.create({
      uploadedBy: sender.id,
      title: 'Приватный трек',
      artist: 'Исполнитель',
      duration: 120,
      size: 4096,
      audioUrl: '/uploads/private-track.mp3',
      category: 'general',
      isPublic: false,
    });

    for (const entity of [
      { type: 'video', id: video.id },
      { type: 'track', id: track.id },
    ]) {
      await assert.rejects(
        () =>
          messageService.sendMessage(
            sender.id,
            receiver.id,
            JSON.stringify(entity)
          ),
        (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
      );
    }

    const count = await Message.count({
      where: {
        senderId: sender.id,
        receiverId: receiver.id,
      },
    });

    assert.equal(count, 0);
  } finally {
    if (track) await track.destroy();
    if (video) await video.destroy();

    await receiver.destroy();
    await sender.destroy();
  }
});

test('Пересылать сообщение могут оба участника исходного диалога', async () => {
  const author = await createUser('message-author');
  const participant = await createUser('message-participant');
  const receiver = await createUser('forward-receiver');

  const forwardedIds = [];
  let source;

  try {
    source = await Message.create({
      senderId: author.id,
      receiverId: participant.id,
      content: 'Настоящий текст сообщения',
    });

    for (const forwarder of [author, participant]) {
      const result = await messageService.sendMessage(
        forwarder.id,
        receiver.id,
        JSON.stringify({
          type: 'message',
          id: source.id,
          text: 'Подменённый текст',
          author: {
            id: 9999,
            name: 'Поддельный автор',
          },
        })
      );

      forwardedIds.push(result.message.id);

      const shared = JSON.parse(result.message.content);

      assert.equal(shared.type, 'message');
      assert.equal(shared.id, source.id);
      assert.equal(shared.text, source.content);
      assert.equal(shared.author.id, author.id);
      assert.equal(shared.author.name, author.name);
    }
  } finally {
    await Message.destroy({
      where: { id: forwardedIds },
    });

    if (source) await source.destroy();

    await receiver.destroy();
    await participant.destroy();
    await author.destroy();
  }
});

test('Посторонний пользователь не может переслать чужое сообщение', async () => {
  const author = await createUser('source-author');
  const participant = await createUser('source-participant');
  const stranger = await createUser('stranger');
  const receiver = await createUser('receiver');

  let source;

  try {
    source = await Message.create({
      senderId: author.id,
      receiverId: participant.id,
      content: 'Частное сообщение',
    });

    await assert.rejects(
      () =>
        messageService.sendMessage(
          stranger.id,
          receiver.id,
          JSON.stringify({
            type: 'message',
            id: source.id,
          })
        ),
      (error) => error.statusCode === 404 && error.code === 'MESSAGE_NOT_FOUND'
    );

    const count = await Message.count({
      where: {
        senderId: stranger.id,
        receiverId: receiver.id,
      },
    });

    assert.equal(count, 0);
  } finally {
    if (source) await source.destroy();

    await receiver.destroy();
    await stranger.destroy();
    await participant.destroy();
    await author.destroy();
  }
});

test('Скрытое сообщение нельзя переслать повторно', async () => {
  const author = await createUser('source-author');
  const participant = await createUser('source-participant');
  const receiver = await createUser('receiver');

  let source;

  try {
    source = await Message.create({
      senderId: author.id,
      receiverId: participant.id,
      content: 'Сообщение для скрытия',
      deletedByReceiver: true,
    });

    const content = JSON.stringify({
      type: 'message',
      id: source.id,
    });

    await assert.rejects(
      () => messageService.sendMessage(participant.id, receiver.id, content),
      (error) => error.statusCode === 404 && error.code === 'MESSAGE_NOT_FOUND'
    );

    // Отправитель ещё видит сообщение и вправе его переслать.
    const result = await messageService.sendMessage(
      author.id,
      receiver.id,
      content
    );

    assert.equal(JSON.parse(result.message.content).text, source.content);

    await Message.destroy({
      where: { id: result.message.id },
    });
  } finally {
    if (source) await source.destroy();

    await receiver.destroy();
    await participant.destroy();
    await author.destroy();
  }
});

test('Повторная пересылка вложенной сущности пока не поддерживается', async () => {
  const author = await createUser('source-author');
  const participant = await createUser('source-participant');
  const receiver = await createUser('receiver');

  let source;

  try {
    // Исходное сообщение уже содержит пересланный пост.
    source = await Message.create({
      senderId: author.id,
      receiverId: participant.id,
      content: JSON.stringify({
        type: 'post',
        id: 123,
        text: 'Текст пересланного поста',
      }),
    });

    // Пользователь пытается переслать сообщение с пересланным постом.
    const content = JSON.stringify({
      type: 'message',
      id: source.id,
    });

    await assert.rejects(
      () => messageService.sendMessage(participant.id, receiver.id, content),
      (error) =>
        error.statusCode === 400 && error.code === 'NESTED_SHARE_NOT_SUPPORTED'
    );

    // При отказе новое сообщение не должно сохраняться.
    const count = await Message.count({
      where: {
        senderId: participant.id,
        receiverId: receiver.id,
      },
    });

    assert.equal(count, 0);
  } finally {
    if (source) await source.destroy();

    await receiver.destroy();
    await participant.destroy();
    await author.destroy();
  }
});

test('Пересланный видеопост сохраняет тип медиа и адреса превью', async () => {
  const author = await createUser('video-post-author');
  const receiver = await createUser('video-post-receiver');

  let post;
  let messageId;

  try {
    post = await Post.create({
      userId: author.id,
      type: 'video',
      text: 'Описание видеопоста',
      postUrl: '/uploads/post-video.mp4',
      thumbnailUrl: '/uploads/post-thumbnail.jpg',
      previewUrl: '/uploads/post-preview.mp4',
      isPublic: true,
    });

    const result = await messageService.sendMessage(
      author.id,
      receiver.id,
      JSON.stringify({
        type: 'post',
        id: post.id,
        mediaType: 'image',
        thumbnailUrl: '/uploads/fake-thumbnail.jpg',
      })
    );

    messageId = result.message.id;

    const shared = JSON.parse(result.message.content);

    assert.equal(shared.type, 'post');
    assert.equal(shared.mediaType, 'video');
    assert.equal(shared.mediaUrl, post.postUrl);
    assert.equal(shared.thumbnailUrl, post.thumbnailUrl);
    assert.equal(shared.previewUrl, post.previewUrl);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }

    if (post) await post.destroy();

    await receiver.destroy();
    await author.destroy();
  }
});

test('Пересланная видеоновость сохраняет тип медиа и адреса превью', async () => {
  const author = await createUser('video-news-author');
  const receiver = await createUser('video-news-receiver');

  let news;
  let messageId;

  try {
    news = await News.create({
      uploadedBy: author.id,
      title: 'Видеоновость',
      text: 'Описание новости',
      category: 'general',
      type: 'video',
      newsUrl: '/uploads/news-video.mp4',
      thumbnailUrl: '/uploads/news-thumbnail.jpg',
      previewUrl: '/uploads/news-preview.mp4',
    });

    const result = await messageService.sendMessage(
      author.id,
      receiver.id,
      JSON.stringify({
        type: 'news',
        id: news.id,
        mediaType: 'image',
      })
    );

    messageId = result.message.id;

    const shared = JSON.parse(result.message.content);

    assert.equal(shared.type, 'news');
    assert.equal(shared.mediaType, 'video');
    assert.equal(shared.mediaUrl, news.newsUrl);
    assert.equal(shared.thumbnailUrl, news.thumbnailUrl);
    assert.equal(shared.previewUrl, news.previewUrl);
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }

    if (news) await news.destroy();

    await receiver.destroy();
    await author.destroy();
  }
});

const deniedShareCases = [
  {
    title: 'Друг автора не может переслать приватный пост постороннему',
    senderRole: 'friend',
    receiverRole: 'outsider',
  },
  {
    title: 'Посторонний не может переслать приватный пост другу автора',
    senderRole: 'outsider',
    receiverRole: 'friend',
  },
];

for (const { title, senderRole, receiverRole } of deniedShareCases) {
  test(title, async () => {
    const author = await createUser('post-author');
    const friend = await createUser('post-friend');
    const outsider = await createUser('post-outsider');

    let friendship;
    let post;

    try {
      friendship = await Friend.create({
        userId: author.id,
        friendId: friend.id,
        status: 'accepted',
      });

      post = await Post.create({
        userId: author.id,
        text: 'Приватный пост',
        type: 'text',
        isPublic: false,
      });

      const users = { friend, outsider };
      const sender = users[senderRole];
      const receiver = users[receiverRole];

      // Отправляем ссылку на оригинальный пост.
      const content = JSON.stringify({
        type: 'post',
        id: post.id,
      });

      await assert.rejects(
        () => messageService.sendMessage(sender.id, receiver.id, content),
        (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
      );

      // При отказе новое сообщение не должно сохраняться.
      const count = await Message.count({
        where: {
          senderId: sender.id,
          receiverId: receiver.id,
        },
      });

      assert.equal(count, 0);
    } finally {
      if (post) await post.destroy();
      if (friendship) await friendship.destroy();

      await outsider.destroy();
      await friend.destroy();
      await author.destroy();
    }
  });
}

test('Пересылка приватных медиа проверяет права обоих участников', async () => {
  const author = await createUser('media-author');
  const friendA = await createUser('media-friend-a');
  const friendB = await createUser('media-friend-b');
  const outsider = await createUser('media-outsider');

  const friendships = [];
  const sentMessageIds = [];

  let video;
  let track;

  try {
    for (const friend of [friendA, friendB]) {
      const friendship = await Friend.create({
        userId: author.id,
        friendId: friend.id,
        status: 'accepted',
      });

      friendships.push(friendship);
    }

    video = await Video.create({
      uploadedBy: author.id,
      title: 'Приватное видео',
      duration: 45,
      size: 4096,
      videoUrl: '/uploads/private-video.mp4',
      thumbnailUrl: '/uploads/private-thumbnail.jpg',
      previewUrl: '/uploads/private-preview.mp4',
      category: 'general',
      isPublic: false,
    });

    track = await Music.create({
      uploadedBy: author.id,
      title: 'Приватный трек',
      artist: 'Исполнитель',
      duration: 120,
      size: 4096,
      audioUrl: '/uploads/private-track.mp3',
      category: 'general',
      isPublic: false,
    });

    const entities = [
      { type: 'video', id: video.id },
      { type: 'track', id: track.id },
    ];

    const allowed = [
      [author, friendA],
      [friendA, friendB],
    ];

    const denied = [
      [friendA, outsider],
      [outsider, friendA],
    ];

    for (const entity of entities) {
      const content = JSON.stringify(entity);

      // Оба участника имеют доступ.
      for (const [sender, receiver] of allowed) {
        const result = await messageService.sendMessage(
          sender.id,
          receiver.id,
          content
        );

        sentMessageIds.push(result.message.id);

        const shared = JSON.parse(result.message.content);

        assert.equal(shared.type, entity.type);
        assert.equal(shared.id, entity.id);
      }

      // У одного участника нет доступа.
      for (const [sender, receiver] of denied) {
        await assert.rejects(
          () => messageService.sendMessage(sender.id, receiver.id, content),
          (error) =>
            error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
        );

        const count = await Message.count({
          where: {
            senderId: sender.id,
            receiverId: receiver.id,
          },
        });

        assert.equal(count, 0);
      }
    }
  } finally {
    if (sentMessageIds.length > 0) {
      await Message.destroy({
        where: { id: sentMessageIds },
      });
    }

    if (track) await track.destroy();
    if (video) await video.destroy();

    for (const friendship of friendships) {
      await friendship.destroy();
    }

    await outsider.destroy();
    await friendB.destroy();
    await friendA.destroy();
    await author.destroy();
  }
});


test('Пересланный пост сохраняется после изменения приватности и удаления оригинала', async () => {
  const author = await createUser('snapshot-author');
  const receiver = await createUser('snapshot-receiver');
  const outsider = await createUser('snapshot-outsider');

  let post;
  let messageId;

  try {
    post = await Post.create({
      userId: author.id,
      type: 'text',
      text: 'Текст оригинальной публикации',
      isPublic: true,
    });

    const content = JSON.stringify({
      type: 'post',
      id: post.id,
    });

    // Пересылаем публичный пост.
    const result = await messageService.sendMessage(
      author.id,
      receiver.id,
      content
    );

    messageId = result.message.id;

    const originalSnapshot = result.message.content;

    // Автор делает пост приватным.
    await post.update({ isPublic: false });

    // Теперь отправить его постороннему нельзя.
    await assert.rejects(
      () =>
        messageService.sendMessage(
          author.id,
          outsider.id,
          content
        ),
      (error) =>
        error.statusCode === 404 &&
        error.code === 'ENTITY_NOT_FOUND'
    );

    // Но ранее отправленная копия осталась в переписке.
    const conversation = await messageService.getConversation({
      currentUserId: receiver.id,
      partnerId: author.id,
    });

    const savedMessage = conversation.messages.find(
      (message) => message.id === messageId
    );

    assert.ok(savedMessage);
    assert.equal(savedMessage.content, originalSnapshot);

    // Удаляем оригинальный пост.
    await post.destroy();
    post = null;

    // Снимок по-прежнему доступен получателю.
    const afterDeletion = await messageService.getConversation({
      currentUserId: receiver.id,
      partnerId: author.id,
    });

    const retainedMessage = afterDeletion.messages.find(
      (message) => message.id === messageId
    );

    assert.ok(retainedMessage);
    assert.equal(retainedMessage.content, originalSnapshot);

    const shared = JSON.parse(retainedMessage.content);

    assert.equal(shared.type, 'post');
    assert.equal(shared.text, 'Текст оригинальной публикации');
  } finally {
    if (messageId) {
      await Message.destroy({ where: { id: messageId } });
    }

    if (post) await post.destroy();

    await outsider.destroy();
    await receiver.destroy();
    await author.destroy();
  }
});
