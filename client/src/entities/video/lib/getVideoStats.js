import { formatDate, formatSize, formatViews } from '../../../shared/utils';

/**
 * Возвращает статистику видео.
 *
 * @param {Object} video - Видео
 * @returns {Array<Object>} Статистика видео
 */
export const getVideoStats = (video) => {
  if (!video) return [];

  const stats = [
    { icon: '📁', value: video.size ? formatSize(video.size) : null },
    {
      icon: '👁️',
      value: video.viewsCount ? formatViews(video.viewsCount ?? 0) : null,
    },
    { icon: '📅', value: formatDate(video.createdAt) },
    { icon: '💬', value: video.commentsCount ?? 0 },
    { icon: video.isLiked ? '❤️' : '🤍', value: video.likesCount ?? 0 },
  ];

  return stats.filter(
    (item) =>
      item.value !== undefined && item.value !== null && item.value !== ''
  );
};
