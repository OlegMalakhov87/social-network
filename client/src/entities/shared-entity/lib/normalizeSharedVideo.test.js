import { normalizeSharedVideo } from './normalizeSharedVideo';

test('Нормализатор сохраняет данные для видеоплеера', () => {
  const video = {
    id: 12,
    title: 'Тестовое видео',
    description: 'Описание',
    videoUrl: '/uploads/video.mp4',
    thumbnailUrl: '/uploads/thumbnail.jpg',
    previewUrl: '/uploads/preview.mp4',
    duration: 120,
    uploader: {
      id: 5,
      name: 'Автор',
    },
  };

  const result = normalizeSharedVideo(video);

  expect(result).toMatchObject({
    id: 12,
    type: 'video',
    mediaType: 'video',
    author: video.uploader,
    title: video.title,
    text: video.description,
    mediaUrl: video.videoUrl,
    videoUrl: video.videoUrl,
    thumbnailUrl: video.thumbnailUrl,
    previewUrl: video.previewUrl,
    duration: video.duration,
  });

  // ID библиотеки не должен становиться ID видео.
  expect(result.id).toBe(video.id);
});
