/**
 * Приводит трек к формату пересылаемой сущности.
 *
 * @param {Object} track - Исходный трек
 * @returns {Object} Данные пересылаемой карточки.
 */
export const normalizeSharedTrack = (track) => ({
  id: track.id,
  type: 'track',
  mediaType: 'audio',
  author: track.uploader || null,
  title: track.title || null,
  artist: track.artist || null,
  text: track.description || null,
  mediaUrl: track.audioUrl || null,
  audioUrl: track.audioUrl || null,
  coverUrl: track.coverUrl || null,
  duration: track.duration ?? null,
  date: track.updatedAt ?? track.createdAt ?? null,
  stats: {
    likesCount: track.likesCount ?? 0,
    isLiked: track.isLiked ?? false,
    commentsCount: track.commentsCount ?? 0,
    playsCount: track.playsCount ?? 0,
  },
});
