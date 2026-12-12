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
const videoService = require('../../src/services/videoService');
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
  let sender;
  let receiver;
  let post;
  let messageId;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');

    post = await Post.create({
      userId: sender.id,
      text: 'Настоящий текст поста',
      type: 'text',
      isPublic: true,
    });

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([post, sender, receiver]),
    ]);
  }
});

test('Приватный пост нельзя переслать через API', async () => {
  let sender;
  let receiver;
  let post;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');

    post = await Post.create({
      userId: sender.id,
      text: 'Приватный пост',
      type: 'text',
      isPublic: false,
    });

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
    await destroyRecords([post, sender, receiver]);
  }
});

test('Обычное сообщение сохраняется без изменений', async () => {
  let sender;
  let receiver;
  let messageId;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');

    const result = await messageService.sendMessage(
      sender.id,
      receiver.id,
      'Привет! Как дела?'
    );

    messageId = result.message.id;

    assert.equal(result.message.content, 'Привет! Как дела?');
  } finally {
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([sender, receiver]),
    ]);
  }
});

test('Пересылка фотографии использует данные Post из БД', async () => {
  let owner;
  let sender;
  let receiver;
  let photo;
  let messageId;

  try {
    owner = await createUser('photo-owner');
    sender = await createUser('photo-sender');
    receiver = await createUser('photo-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([photo, owner, sender, receiver]),
    ]);
  }
});

test('Приватную фотографию нельзя переслать', async () => {
  let sender;
  let receiver;
  let photo;

  try {
    sender = await createUser('photo-sender');
    receiver = await createUser('photo-receiver');

    photo = await Post.create({
      userId: sender.id,
      type: 'image',
      text: 'Приватная фотография',
      postUrl: '/uploads/private-photo.jpg',
      isPublic: false,
    });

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
    await destroyRecords([photo, sender, receiver]);
  }
});

test('Текстовый пост нельзя выдавать за фотографию', async () => {
  let sender;
  let receiver;
  let post;

  try {
    sender = await createUser('sender');
    receiver = await createUser('receiver');

    post = await Post.create({
      userId: sender.id,
      type: 'text',
      text: 'Обычный текстовый пост',
      isPublic: true,
    });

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
    await destroyRecords([post, sender, receiver]);
  }
});

test('Пересылка новости использует достоверные данные БД', async () => {
  let owner;
  let sender;
  let receiver;
  let news;
  let messageId;

  try {
    owner = await createUser('news-owner');
    sender = await createUser('news-sender');
    receiver = await createUser('news-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([news, owner, sender, receiver]),
    ]);
  }
});

test('Пересылка комментария использует достоверные данные БД', async () => {
  let author;
  let sender;
  let receiver;
  let post;
  let comment;
  let messageId;

  try {
    author = await createUser('comment-author');
    sender = await createUser('comment-sender');
    receiver = await createUser('comment-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([comment, post, receiver, sender, author]),
    ]);
  }
});

test('Комментарий приватного поста доступен для пересылки только пользователям с правами', async () => {
  let author;
  let friend;
  let outsider;
  let post;
  let comment;
  let friendship;
  const sentMessageIds = [];

  try {
    author = await createUser('comment-author');
    friend = await createUser('comment-friend');
    outsider = await createUser('comment-outsider');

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

    // Без дружбы получатель не имеет доступа.
    await assert.rejects(
      () => messageService.sendMessage(author.id, friend.id, content),
      (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
    );

    friendship = await Friend.create({
      userId: author.id,
      friendId: friend.id,
      status: 'accepted',
    });

    // Автор пересылает комментарий своему другу.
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

    // Друг пересылает комментарий автору.
    const reverseResult = await messageService.sendMessage(
      friend.id,
      author.id,
      content
    );

    sentMessageIds.push(reverseResult.message.id);

    // Друг не отправляет комментарий постороннему.
    await assert.rejects(
      () => messageService.sendMessage(friend.id, outsider.id, content),
      (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
    );

    // Посторонний не отправляет комментарий другу автора.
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
    await runCleanup([
      () => destroyByIds(Message, sentMessageIds),
      () =>
        destroyRecords([friendship, comment, post, outsider, friend, author]),
    ]);
  }
});

test('Комментарий новости можно переслать другому пользователю', async () => {
  let author;
  let receiver;
  let news;
  let comment;
  let messageId;

  try {
    author = await createUser('news-comment-author');
    receiver = await createUser('news-comment-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([comment, news, receiver, author]),
    ]);
  }
});

test('Пересылка видео использует данные БД и сохраняет поля плеера', async () => {
  let owner;
  let sender;
  let receiver;
  let video;
  let messageId;

  try {
    owner = await createUser('video-owner');
    sender = await createUser('video-sender');
    receiver = await createUser('video-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([video, receiver, sender, owner]),
    ]);
  }
});

test('Пересылка трека сохраняет данные для аудиоплеера', async () => {
  let owner;
  let sender;
  let receiver;
  let track;
  let messageId;

  try {
    owner = await createUser('track-owner');
    sender = await createUser('track-sender');
    receiver = await createUser('track-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([track, receiver, sender, owner]),
    ]);
  }
});

test('Владелец не может переслать приватные видео и треки постороннему', async () => {
  let sender;
  let receiver;
  let video;
  let track;

  try {
    sender = await createUser('private-media-owner');
    receiver = await createUser('private-media-receiver');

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
    await destroyRecords([track, video, receiver, sender]);
  }
});

test('Пересылать сообщение могут оба участника исходного диалога', async () => {
  let author;
  let participant;
  let receiver;
  let source;
  const forwardedIds = [];

  try {
    author = await createUser('message-author');
    participant = await createUser('message-participant');
    receiver = await createUser('forward-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, forwardedIds),
      () => destroyRecords([source, receiver, participant, author]),
    ]);
  }
});

test('Посторонний пользователь не может переслать чужое сообщение', async () => {
  let author;
  let participant;
  let stranger;
  let receiver;
  let source;

  try {
    author = await createUser('source-author');
    participant = await createUser('source-participant');
    stranger = await createUser('stranger');
    receiver = await createUser('receiver');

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
    await destroyRecords([source, receiver, stranger, participant, author]);
  }
});

test('Скрытое сообщение нельзя переслать повторно', async () => {
  let author;
  let participant;
  let receiver;
  let source;
  let forwardedId;

  try {
    author = await createUser('source-author');
    participant = await createUser('source-participant');
    receiver = await createUser('receiver');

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

    // Отправитель ещё видит сообщение и пересылает его.
    const result = await messageService.sendMessage(
      author.id,
      receiver.id,
      content
    );

    forwardedId = result.message.id;

    assert.equal(JSON.parse(result.message.content).text, source.content);
  } finally {
    await runCleanup([
      () => destroyByIds(Message, forwardedId),
      () => destroyRecords([source, receiver, participant, author]),
    ]);
  }
});

test('Повторная пересылка вложенной сущности пока не поддерживается', async () => {
  let author;
  let participant;
  let receiver;
  let source;

  try {
    author = await createUser('source-author');
    participant = await createUser('source-participant');
    receiver = await createUser('receiver');

    // Исходное сообщение содержит пересланный пост.
    source = await Message.create({
      senderId: author.id,
      receiverId: participant.id,
      content: JSON.stringify({
        type: 'post',
        id: 123,
        text: 'Текст пересланного поста',
      }),
    });

    // Участник пытается переслать сообщение с пересланным постом.
    const content = JSON.stringify({
      type: 'message',
      id: source.id,
    });

    await assert.rejects(
      () => messageService.sendMessage(participant.id, receiver.id, content),
      (error) =>
        error.statusCode === 400 && error.code === 'NESTED_SHARE_NOT_SUPPORTED'
    );

    // Отказ не сохраняет новое сообщение.
    const count = await Message.count({
      where: {
        senderId: participant.id,
        receiverId: receiver.id,
      },
    });

    assert.equal(count, 0);
  } finally {
    await destroyRecords([source, receiver, participant, author]);
  }
});

test('Пересланный видеопост сохраняет тип медиа и адреса превью', async () => {
  let author;
  let receiver;
  let post;
  let messageId;

  try {
    author = await createUser('video-post-author');
    receiver = await createUser('video-post-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([post, receiver, author]),
    ]);
  }
});

test('Пересланная видеоновость сохраняет тип медиа и адреса превью', async () => {
  let author;
  let receiver;
  let news;
  let messageId;

  try {
    author = await createUser('video-news-author');
    receiver = await createUser('video-news-receiver');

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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([news, receiver, author]),
    ]);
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
    let author;
    let friend;
    let outsider;
    let friendship;
    let post;

    try {
      author = await createUser('post-author');
      friend = await createUser('post-friend');
      outsider = await createUser('post-outsider');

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

      // Отправляет ссылку на оригинальный пост.
      const content = JSON.stringify({
        type: 'post',
        id: post.id,
      });

      await assert.rejects(
        () => messageService.sendMessage(sender.id, receiver.id, content),
        (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
      );

      // Отказ не сохраняет новое сообщение.
      const count = await Message.count({
        where: {
          senderId: sender.id,
          receiverId: receiver.id,
        },
      });

      assert.equal(count, 0);
    } finally {
      await destroyRecords([post, friendship, outsider, friend, author]);
    }
  });
}

test('Пересылка приватных медиа проверяет права обоих участников', async () => {
  let author;
  let friendA;
  let friendB;
  let outsider;
  let video;
  let track;
  const friendships = [];
  const sentMessageIds = [];

  try {
    author = await createUser('media-author');
    friendA = await createUser('media-friend-a');
    friendB = await createUser('media-friend-b');
    outsider = await createUser('media-outsider');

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

      // Оба участника имеют доступ к материалу.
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

      // Один из участников не имеет доступа.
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
    await runCleanup([
      () => destroyByIds(Message, sentMessageIds),
      () =>
        destroyRecords([
          track,
          video,
          ...friendships,
          outsider,
          friendB,
          friendA,
          author,
        ]),
    ]);
  }
});

test('Пересланный пост сохраняется после изменения приватности и удаления оригинала', async () => {
  let author;
  let receiver;
  let outsider;
  let post;
  let messageId;

  try {
    author = await createUser('snapshot-author');
    receiver = await createUser('snapshot-receiver');
    outsider = await createUser('snapshot-outsider');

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

    // Пересылает публичный пост.
    const result = await messageService.sendMessage(
      author.id,
      receiver.id,
      content
    );

    messageId = result.message.id;

    const originalSnapshot = result.message.content;

    // Автор делает пост приватным.
    await post.update({ isPublic: false });

    // Посторонний больше не может отправить этот пост.
    await assert.rejects(
      () => messageService.sendMessage(author.id, outsider.id, content),
      (error) => error.statusCode === 404 && error.code === 'ENTITY_NOT_FOUND'
    );

    // Ранее отправленная копия остаётся в переписке.
    const conversation = await messageService.getConversation({
      currentUserId: receiver.id,
      partnerId: author.id,
    });

    const savedMessage = conversation.messages.find(
      (message) => message.id === messageId
    );

    assert.ok(savedMessage);
    assert.equal(savedMessage.content, originalSnapshot);

    // Удаляет оригинальный пост.
    await post.destroy();
    post = null;

    // Снимок остаётся доступен получателю.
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
    await runCleanup([
      () => destroyByIds(Message, messageId),
      () => destroyRecords([post, outsider, receiver, author]),
    ]);
  }
});

test('Копия личного сообщения сохраняется после удаления оригинала', async () => {
  let author;
  let participant;
  let receiver;
  let source;
  let forwardedId;

  try {
    author = await createUser('original-author');
    participant = await createUser('original-participant');
    receiver = await createUser('forward-receiver');

    // A отправляет сообщение B.
    source = await Message.create({
      senderId: author.id,
      receiverId: participant.id,
      content: 'Исходный текст сообщения',
    });

    // B пересылает сообщение C.
    const result = await messageService.sendMessage(
      participant.id,
      receiver.id,
      JSON.stringify({
        type: 'message',
        id: source.id,
      })
    );

    forwardedId = result.message.id;

    const snapshot = JSON.parse(result.message.content);

    assert.equal(snapshot.type, 'message');
    assert.equal(snapshot.text, source.content);
    assert.equal(snapshot.author.id, author.id);

    // C не получает доступ к переписке A и B.
    await assert.rejects(
      () => messageService.getMessageById(source.id, receiver.id),
      (error) => error.statusCode === 404 && error.code === 'MESSAGE_NOT_FOUND'
    );

    // A и B скрывают оригинальное сообщение.
    await messageService.hideMessage(author.id, source.id);
    await messageService.hideMessage(participant.id, source.id);

    // Имитирует физическое удаление оригинала очисткой.
    await source.destroy();
    source = null;

    // C видит полученную копию, несмотря на удаление оригинала.
    const conversation = await messageService.getConversation({
      currentUserId: receiver.id,
      partnerId: participant.id,
    });

    const savedMessage = conversation.messages.find(
      (message) => message.id === forwardedId
    );

    assert.ok(savedMessage);

    const savedSnapshot = JSON.parse(savedMessage.content);

    assert.deepEqual(savedSnapshot, snapshot);
  } finally {
    await runCleanup([
      () => destroyByIds(Message, forwardedId),
      () => destroyRecords([source, receiver, participant, author]),
    ]);
  }
});

test('Блокировка запрещает доступ к публичному видео', async () => {
  let owner;
  let viewer;
  let video;
  let relationship;

  try {
    owner = await createUser('video-owner');
    viewer = await createUser('blocked-viewer');

    video = await Video.create({
      uploadedBy: owner.id,
      title: 'Публичное видео',
      duration: 45,
      size: 4096,
      videoUrl: '/uploads/test-video.mp4',
      previewUrl: '/uploads/test-preview.mp4',
      thumbnailUrl: '/uploads/test-thumbnail.jpg',
      category: 'general',
      isPublic: true,
    });

    // До блокировки видео доступно.
    const before = await videoService.getVideoById(video.id, viewer.id);

    assert.equal(before.video.id, video.id);

    relationship = await Friend.create({
      userId: owner.id,
      friendId: viewer.id,
      status: 'blocked',
    });

    await assert.rejects(
      () => videoService.getVideoById(video.id, viewer.id),
      (error) => {
        assert.equal(error.statusCode, 404);
        assert.equal(error.code, 'ENTITY_NOT_FOUND');
        return true;
      }
    );

    // Владелец по-прежнему может открыть своё видео.
    const ownVideo = await videoService.getVideoById(video.id, owner.id);

    assert.equal(ownVideo.video.id, video.id);
  } finally {
    await destroyRecords([relationship, video, viewer, owner]);
  }
});
