const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');

const { sequelize, User, Video, TemporaryMedia } = require('../../db/models');

const videoService = require('../../src/services/videoService');
const temporaryMediaService = require('../../src/services/temporaryMediaService');
const { destroyRecords, runCleanup } = require('../helpers/cleanup');

if (
  process.env.NODE_ENV !== 'test' ||
  sequelize.getDatabaseName() !== 'socialnet_test'
) {
  throw new Error('Требуется тестовая БД socialnet_test');
}

after(async () => {
  await sequelize.close();
});

const createUser = async (name) =>
  User.create({
    name: `${name}-${randomUUID()}`,
    email: `${randomUUID()}@example.com`,
    passwordHash: await bcrypt.hash('test-password', 4),
  });

test('Нельзя создать видео с чужим временным видеофайлом', async () => {
  let owner;
  let uploader;
  let videoUrl;

  const urls = [];

  try {
    owner = await createUser('video-owner');
    uploader = await createUser('video-uploader');

    const uniqueId = randomUUID();

    videoUrl = `/uploads/videos/video/${uniqueId}.mp4`;
    const previewUrl = `/uploads/videos/previews/${uniqueId}.mp4`;
    const thumbnailUrl = `/uploads/videos/thumbnails/${uniqueId}.jpg`;

    urls.push(videoUrl, previewUrl, thumbnailUrl);

    await temporaryMediaService.registerMany([
      {
        userId: owner.id,
        url: videoUrl,
        mediaType: 'video',
        fieldName: 'videoUrl',
      },
      {
        userId: uploader.id,
        url: previewUrl,
        mediaType: 'video',
        fieldName: 'previewUrl',
      },
      {
        userId: uploader.id,
        url: thumbnailUrl,
        mediaType: 'image',
        fieldName: 'thumbnailUrl',
      },
    ]);

    await assert.rejects(
      () =>
        videoService.createVideo(uploader.id, {
          title: 'Тестовое видео',
          duration: 45,
          size: 4096,
          category: 'general',
          isPublic: true,
          videoUrl,
          previewUrl,
          thumbnailUrl,
        }),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, 'TEMPORARY_MEDIA_FORBIDDEN');
        return true;
      }
    );

    const savedVideos = await Video.count({
      where: { videoUrl },
    });

    assert.equal(savedVideos, 0);
  } finally {
    await runCleanup([
      () => (videoUrl ? Video.destroy({ where: { videoUrl } }) : undefined),
      () =>
        urls.length
          ? TemporaryMedia.destroy({ where: { url: urls } })
          : undefined,
      () => destroyRecords([uploader, owner]),
    ]);
  }
});
