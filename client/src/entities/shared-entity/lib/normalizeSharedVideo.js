/**
 * Приводит видео к формату пересылаемой сущности.
 *
 * @param {Object} video - Исходное видео
 * @returns {Object} Данные пересылаемой карточки.
 */
export const normalizeSharedVideo = (video) => ({
  id: video.id,
  type: 'video',
  mediaType: 'video',
  author: video.uploader ?? null,
  title: video.title ?? null,
  text: video.description ?? null,
  mediaUrl: video.videoUrl ?? null,
  videoUrl: video.videoUrl ?? null,
  thumbnailUrl: video.thumbnailUrl ?? null,
  previewUrl: video.previewUrl ?? null,
  duration: video.duration ?? null,
  date: video.updatedAt ?? video.createdAt ?? null,
  stats: {
    likesCount: video.likesCount ?? 0,
    isLiked: video.isLiked ?? false,
    viewsCount: video.viewsCount ?? 0,
    commentsCount: video.commentsCount ?? 0,
  },
});
