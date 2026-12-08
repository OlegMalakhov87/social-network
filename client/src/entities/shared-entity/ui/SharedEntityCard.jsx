import { useState } from 'react';
import { getOriginalEntityPath, getStatsItems } from '..';
import {
  BaseCard,
  Button,
  EntityContent,
  EntityMeta,
  EntityStats,
  Image,
  MediaPreview,
  Text,
} from '../../../shared/ui';

import style from './SharedEntityCard.module.css';

const DESCRIPTION_PREVIEW_LENGTH = 180;

/**
 * Отображает карточку общей сущности в сообщении.
 *
 * @param {Object} props - Свойства компонента.
 * @param {Object} props.entity - Общая сущность.
 * @param {Function} props.onPlayMedia - Обработчик воспроизведения.
 * @param {Function} [props.onOpenOriginal] - Переход к оригиналу по адресу.
 * @returns {JSX.Element|null} Разметка карточки.
 */

export const SharedEntityCard = ({ entity, onPlayMedia, onOpenOriginal }) => {
  const [expanded, setExpanded] = useState(false);

  if (!entity) return null;

  const originalPath = getOriginalEntityPath(entity);

  const hasLongDescription =
    typeof entity.text === 'string' &&
    entity.text.length > DESCRIPTION_PREVIEW_LENGTH;

  const statsItems = getStatsItems(entity);

  const isVideo = entity.mediaType === 'video' || entity.type === 'video';

  const isTrack = entity.type === 'track' || entity.mediaType === 'audio';

  const isImage = entity.type === 'photo' || entity.mediaType === 'image';

  return (
    <BaseCard
      className={style.sharedCard}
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
                  fallback="/no-image-1200x720.png"
                  className={style.image}
                />
              )}
            </div>
          )}

          {entity.text && (
            <div className={style.description}>
              <Text
                linkify
                variant="body2"
                className={
                  hasLongDescription && !expanded ? style.clampedText : ''
                }
              >
                {entity.text}
              </Text>

              {hasLongDescription && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={expanded}
                  onClick={() => setExpanded((prev) => !prev)}
                >
                  {expanded ? 'Свернуть' : 'Читать полностью'}
                </Button>
              )}
            </div>
          )}
        </EntityContent>
      }
      footer={
        (statsItems.length > 0 || (originalPath && onOpenOriginal)) && (
          <div className={style.sharedFooter}>
            {statsItems.length > 0 && (
              <div
                className={style.publicationStats}
                role="group"
                aria-label="Статистика оригинала"
              >
                <span className={style.publicationStatsLabel}>Оригинал</span>

                <EntityStats
                  items={statsItems}
                  className={style.publicationStatsValues}
                />
              </div>
            )}

            {originalPath && onOpenOriginal && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onOpenOriginal(originalPath)}
              >
                Открыть оригинал
              </Button>
            )}
          </div>
        )
      }
    />
  );
};
