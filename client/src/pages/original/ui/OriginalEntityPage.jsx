import { useParams } from 'react-router-dom';

import { fetchCommentById } from '../../../entities/comment';
import { fetchNewsById } from '../../../entities/news';
import { fetchPostById } from '../../../entities/post';
import {
  getOriginalEntityPath,
  getSharedEntityTypeLabel,
  normalizeSharedComment,
  normalizeSharedNews,
  normalizeSharedPost,
  normalizeSharedTrack,
  normalizeSharedVideo,
  SharedEntityCard,
} from '../../../entities/shared-entity';
import { fetchTrackById } from '../../../entities/track';
import { fetchVideoById } from '../../../entities/video';
import { useAbortableRequest } from '../../../shared/hooks';
import {
  ContentEmptyState,
  ContentState,
  PageLayout,
  SectionCard,
} from '../../../shared/ui';

const UNAVAILABLE_ORIGINAL = { unavailable: true };

/**
 * Загружает и показывает оригинальную сущность.
 *
 * @param {Object} props - Свойства компонента.
 * @param {string} props.type - Тип сущности.
 * @param {number} props.id - Идентификатор оригинала.
 * @returns {JSX.Element} Страница оригинала.
 */
const OriginalEntityContent = ({ type, id }) => {
  const isValid = getOriginalEntityPath({ type, id }) !== null;

  const {
    data: entity,
    isLoading,
    error,
    execute,
  } = useAbortableRequest({
    fetcher: async (signal) => {
      try {
        if (type === 'news') {
          const news = await fetchNewsById(id, { signal });
          return normalizeSharedNews(news);
        }

        if (type === 'comment') {
          const comment = await fetchCommentById(id, { signal });
          return normalizeSharedComment(comment);
        }

        if (type === 'video') {
          const video = await fetchVideoById(id, { signal });

          return normalizeSharedVideo(video);
        }

        if (type === 'track') {
          const track = await fetchTrackById(id, { signal });

          return normalizeSharedTrack(track);
        }

        const post = await fetchPostById(id, { signal });

        if (type === 'photo' && post.type !== 'image') {
          return UNAVAILABLE_ORIGINAL;
        }

        const normalized = normalizeSharedPost(post);

        return type === 'photo' ? { ...normalized, type: 'photo' } : normalized;
      } catch (error) {
        if (error.response?.status === 404) {
          return UNAVAILABLE_ORIGINAL;
        }

        throw error;
      }
    },
    deps: [type, id],
    options: {
      autoFetch: isValid,
    },
  });

  const isUnavailable = entity?.unavailable === true;

  return (
    <PageLayout
      title={
        isValid
          ? `Оригинал · ${getSharedEntityTypeLabel({ type })}`
          : 'Оригинал'
      }
    >
      <SectionCard>
        {!isValid ? (
          <ContentEmptyState
            icon="🔗"
            title="Некорректная ссылка"
            description="Проверьте адрес материала."
          />
        ) : (
          <ContentState
            loading={isLoading || (!entity && !error)}
            error={error}
            isEmpty={!entity || isUnavailable}
            emptyTitle="Оригинал недоступен"
            emptyDescription="Материал удалён или у вас нет доступа."
            onRetry={execute}
          >
            {!isUnavailable && <SharedEntityCard entity={entity} />}
          </ContentState>
        )}
      </SectionCard>
    </PageLayout>
  );
};

/**
 * Изолирует состояние загрузки для каждого адреса оригинала.
 *
 * @returns {JSX.Element} Страница оригинала.
 */
export const OriginalEntityPage = () => {
  const { type, id } = useParams();

  return (
    <OriginalEntityContent key={`${type}:${id}`} type={type} id={Number(id)} />
  );
};
