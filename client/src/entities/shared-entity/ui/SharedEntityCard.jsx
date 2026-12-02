import { getStatsItems } from '..';
import {
  BaseCard,
  EntityContent,
  EntityMeta,
  EntityStats,
  Image,
  MediaPreview,
  Text,
} from '../../../shared/ui';

import style from './SharedEntityCard.module.css';

/**
 * Отображает карточку общей сущности в сообщении.
 *
 * @param {Object} props - Свойства компонента.
 * @param {Object} props.entity - Общая сущность.
 * @param {Function} props.onPlayMedia - Обработчик воспроизведения.
 * @returns {JSX.Element|null} Разметка карточки.
 */

export const SharedEntityCard = ({ entity, onPlayMedia }) => {
  if (!entity) return null;

  const statsItems = getStatsItems(entity);

  const isVideo = entity.mediaType === 'video' || entity.type === 'video';

  const isTrack = entity.type === 'track' || entity.mediaType === 'audio';

  const isImage = entity.type === 'photo' || entity.mediaType === 'image';

  return (
    <BaseCard
      header={
        <EntityMeta
          avatar={entity.author?.avatarUrl}
          title={entity.author?.name}
        />
      }
      content={
        <EntityContent>
          {entity.title && (
            <Text as="h4" variant="body2">
              {entity.title}
            </Text>
          )}

          {isTrack && entity.artist && (
            <Text variant="body2">{entity.artist}</Text>
          )}

          {entity.mediaUrl && (isVideo || isTrack || isImage) && (
            <div className={style.mediaWrapper}>
              {isVideo ? (
                <MediaPreview
                  item={entity}
                  src={entity.thumbnailUrl}
                  preview={entity.previewUrl}
                  type="video"
                  alt={entity.title || 'Видео'}
                  fallback="/no-thumbnail-1200x720.png"
                  clickable={Boolean(onPlayMedia)}
                  onClick={() => onPlayMedia?.(entity)}
                />
              ) : isTrack ? (
                <MediaPreview
                  item={entity}
                  src={entity.coverUrl}
                  type="image"
                  alt={entity.title || 'Обложка трека'}
                  fallback="/no-cover-640x360.png"
                  clickable={Boolean(onPlayMedia)}
                  onClick={() => onPlayMedia?.(entity)}
                />
              ) : (
                <Image
                  src={entity.mediaUrl}
                  alt={entity.title || 'Изображение'}
                  fallback="/image.jpg"
                  className={style.image}
                />
              )}
            </div>
          )}

          {entity.text && <Text linkify={true}>{entity.text}</Text>}
        </EntityContent>
      }
      footer={<EntityStats items={statsItems} />}
    />
  );
};
