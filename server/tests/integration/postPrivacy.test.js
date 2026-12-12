const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');

const app = require('../../src/app');
const { redis } = require('../../src/lib/redis');
const refreshSessionService = require('../../src/services/refreshSessionService');
const { sequelize, User, Post, Friend } = require('../../db/models');
const { destroyRecords } = require('../../tests/helpers/cleanup');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Интеграционные тесты разрешены только в socialnet_test');
}

const createTestEmail = () =>
  `post-test-${randomUUID().replaceAll('-', '')}@example.com`;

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

test('GET /posts/:id/shared → 200 для своего поста', async () => {
  let owner;
  let token;
  let post;

  try {
    owner = await createUser('owner');
    token = await signToken(owner);
    post = await Post.create({
      userId: owner.id,
      text: 'private to me',
      type: 'text',
      isPublic: false,
    });

    const response = await fetch(`${baseUrl}/api/posts/${post.id}/shared`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.post.id, post.id);
  } finally {
    await destroyRecords([post, owner]);
  }
});

test('GET /posts/:id/shared → 200 для чужого публичного поста', async () => {
  let owner;
  let stranger;
  let token;
  let post;

  try {
    owner = await createUser('owner');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    post = await Post.create({
      userId: owner.id,
      text: 'public',
      type: 'text',
      isPublic: true,
    });

    const response = await fetch(`${baseUrl}/api/posts/${post.id}/shared`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
  } finally {
    await destroyRecords([post, owner, stranger]);
  }
});

test('GET /posts/:id/shared → 404 для чужого приватного поста', async () => {
  let owner;
  let stranger;
  let token;
  let post;

  try {
    owner = await createUser('owner');
    stranger = await createUser('stranger');
    token = await signToken(stranger);
    post = await Post.create({
      userId: owner.id,
      text: 'secret',
      type: 'text',
      isPublic: false,
    });

    const response = await fetch(`${baseUrl}/api/posts/${post.id}/shared`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.code, 'ENTITY_NOT_FOUND');
  } finally {
    await destroyRecords([post, owner, stranger]);
  }
});

test('GET /posts/:id/shared → 200 для чужого приватного поста, если автор — друг', async () => {
  let owner;
  let friend;
  let token;
  let post;
  let friendship;

  try {
    owner = await createUser('owner');
    friend = await createUser('friend');
    token = await signToken(friend);
    post = await Post.create({
      userId: owner.id,
      text: 'for friends only',
      type: 'text',
      isPublic: false,
    });
    friendship = await Friend.create({
      userId: owner.id,
      friendId: friend.id,
      status: 'accepted',
    });

    const response = await fetch(`${baseUrl}/api/posts/${post.id}/shared`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
  } finally {
    await destroyRecords([friendship, post, owner, friend]);
  }
});

test('Приватный пост недоступен при pending и blocked', async () => {
  let owner;
  let reader;
  let post;
  let relationship;
  let reverseBlock;

  try {
    owner = await createUser('private-owner');
    reader = await createUser('private-reader');

    const token = await signToken(reader);

    post = await Post.create({
      userId: owner.id,
      type: 'text',
      text: 'Приватная публикация',
      isPublic: false,
    });

    relationship = await Friend.create({
      userId: owner.id,
      friendId: reader.id,
      status: 'pending',
    });

    const getStatus = async () => {
      const response = await fetch(`${baseUrl}/api/posts/${post.id}/shared`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      return response.status;
    };

    // Заявка в друзья не предоставляет доступ.
    assert.equal(await getStatus(), 404);

    // Блокировка тоже не предоставляет доступ.
    await relationship.update({ status: 'blocked' });
    assert.equal(await getStatus(), 404);

    // Принятая дружба предоставляет доступ.
    await relationship.update({ status: 'accepted' });
    assert.equal(await getStatus(), 200);

    // Обратная блокировка должна иметь приоритет.
    reverseBlock = await Friend.create({
      userId: reader.id,
      friendId: owner.id,
      status: 'blocked',
    });

    assert.equal(await getStatus(), 404);
  } finally {
    await destroyRecords([relationship, post, reader, owner, reverseBlock]);
  }
});

test('Список постов учитывает дружбу и блокировки', async () => {
  let owner;
  let reader;
  let publicPost;
  let privatePost;
  let friendship;
  let reverseBlock;

  try {
    owner = await createUser('posts-owner');
    reader = await createUser('posts-reader');

    const token = await signToken(reader);

    publicPost = await Post.create({
      userId: owner.id,
      type: 'text',
      text: 'Публичный пост',
      isPublic: true,
    });

    privatePost = await Post.create({
      userId: owner.id,
      type: 'text',
      text: 'Приватный пост',
      isPublic: false,
    });

    const getPosts = async () => {
      const response = await fetch(
        `${baseUrl}/api/posts/${owner.id}?page=1&limit=10`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      return {
        status: response.status,
        body: await response.json(),
      };
    };

    // Посторонний видит только публичный пост.
    let result = await getPosts();
    assert.equal(result.status, 200);
    assert.deepEqual(
      result.body.posts.map((post) => post.id),
      [publicPost.id]
    );

    friendship = await Friend.create({
      userId: owner.id,
      friendId: reader.id,
      status: 'accepted',
    });

    // Друг видит обе публикации.
    result = await getPosts();
    assert.equal(result.status, 200);
    assert.deepEqual(
      new Set(result.body.posts.map((post) => post.id)),
      new Set([publicPost.id, privatePost.id])
    );

    // Владелец блокирует читателя.
    await friendship.update({ status: 'blocked' });

    result = await getPosts();
    assert.equal(result.status, 404);
    assert.equal(result.body.code, 'USER_NOT_FOUND');

    // Проверяется обратная блокировка при устаревшей записи accepted.
    await friendship.update({ status: 'accepted' });

    reverseBlock = await Friend.create({
      userId: reader.id,
      friendId: owner.id,
      status: 'blocked',
    });

    result = await getPosts();
    assert.equal(result.status, 404);
    assert.equal(result.body.code, 'USER_NOT_FOUND');
  } finally {
    await destroyRecords([
      reverseBlock,
      friendship,
      privatePost,
      publicPost,
      reader,
      owner,
    ]);
  }
});
