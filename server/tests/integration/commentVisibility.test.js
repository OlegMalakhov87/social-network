const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const { sequelize, User, News, Post, Comment } = require('../../db/models');

const commentService = require('../../src/services/commentService');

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
 * Создаёт пользователя для интеграционных тестов.
 *
 * @param {string} name - Префикс имени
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

test('Комментарии новости доступны пользователю без дружбы с автором', async () => {
  let author;
  let reader;
  let news;
  let comment;

  try {
    author = await createUser('news-author');
    reader = await createUser('news-reader');

    news = await News.create({
      uploadedBy: author.id,
      title: 'Тестовая новость',
      text: 'Текст новости',
      category: 'general',
      type: 'text',
    });

    comment = await Comment.create({
      userId: author.id,
      targetType: 'News',
      targetId: news.id,
      text: 'Комментарий к новости',
    });

    // Проверяет получение конкретного комментария.
    const result = await commentService.getCommentById(comment.id, reader.id);

    assert.equal(result.comment.id, comment.id);
    assert.equal(result.comment.text, comment.text);

    // Проверяет получение списка комментариев новости.
    const conversation = await commentService.getCommentsByTarget({
      targetType: 'news',
      targetId: news.id,
      currentUserId: reader.id,
      page: 1,
      limit: 30,
    });

    assert.equal(conversation.comments.length, 1);
    assert.equal(conversation.comments[0].id, comment.id);
  } finally {
    if (comment) await comment.destroy();
    if (news) await news.destroy();

    await reader?.destroy();
    await author?.destroy();
  }
});

test('Приватность поста по-прежнему защищает его комментарии', async () => {
  let author;
  let stranger;
  let post;
  let comment;

  try {
    author = await createUser('post-author');
    stranger = await createUser('post-stranger');

    post = await Post.create({
      userId: author.id,
      text: 'Приватный пост',
      type: 'text',
      isPublic: false,
    });

    comment = await Comment.create({
      userId: author.id,
      targetType: 'Post',
      targetId: post.id,
      text: 'Комментарий приватного поста',
    });

    // Автор читает комментарий собственного поста.
    const ownResult = await commentService.getCommentById(
      comment.id,
      author.id
    );

    assert.equal(ownResult.comment.id, comment.id);

    // Посторонний пользователь не читает этот комментарий.
    await assert.rejects(
      () => commentService.getCommentById(comment.id, stranger.id),
      (error) => error.statusCode === 404
    );

    await assert.rejects(
      () =>
        commentService.getCommentsByTarget({
          targetType: 'posts',
          targetId: post.id,
          currentUserId: stranger.id,
        }),
      (error) => error.statusCode === 404
    );

    // После публикации поста комментарий становится доступным.
    await post.update({ isPublic: true });

    const publicResult = await commentService.getCommentById(
      comment.id,
      stranger.id
    );

    assert.equal(publicResult.comment.id, comment.id);
  } finally {
    if (comment) await comment.destroy();
    if (post) await post.destroy();

    await stranger?.destroy();
    await author?.destroy();
  }
});
