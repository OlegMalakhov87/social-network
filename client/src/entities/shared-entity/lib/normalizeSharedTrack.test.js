import { normalizeSharedTrack } from './normalizeSharedTrack';

test('Нормализатор сохраняет данные для аудиоплеера', () => {
  const track = {
    id: 12,
    title: 'Тестовый трек',
    artist: 'Исполнитель',
    audioUrl: '/uploads/track.mp3',
    coverUrl: '/uploads/cover.jpg',
    duration: 180,
    isPublic: true,
  };

  const result = normalizeSharedTrack(track);

  expect(result).toMatchObject({
    id: 12,
    type: 'track',
    mediaType: 'audio',
    title: track.title,
    artist: track.artist,
    mediaUrl: track.audioUrl,
    audioUrl: track.audioUrl,
    coverUrl: track.coverUrl,
    duration: track.duration,
  });
});
