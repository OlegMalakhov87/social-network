
import { useParams } from 'react-router-dom';

import { fetchNewsById } from '../../../entities/news';
import { fetchPostById } from '../../../entities/post';
import {
  getOriginalEntityPath,
  getSharedEntityTypeLabel,
  normalizeSharedNews,
  normalizeSharedPost,
  SharedEntityCard,
} from '../../../entities/shared-entity';
import { useAbortableRequest } from '../../../shared/hooks';
import {
  ContentEmptyState,
  ContentState,
  PageLayout,
  SectionCard,
} from '../../../shared/ui';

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
      if (type === 'news') {
        const news = await fetchNewsById(id, { signal });
        return normalizeSharedNews(news);
      }

      const post = await fetchPostById(id, { signal });

      // Фото и пост используют одну таблицу, но отличаются типом.
      if (type === 'photo' && post.type !== 'image') {
        throw new Error('Фотография не найдена');
      }

      const normalized = normalizeSharedPost(post);

      return type === 'photo'
        ? { ...normalized, type: 'photo' }
        : normalized;
    },
    deps: [type, id],
    options: {
      autoFetch: isValid,
    },
  });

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
            isEmpty={!entity}
            emptyTitle="Оригинал недоступен"
            emptyDescription="Материал удалён или у вас нет доступа."
            onRetry={execute}
          >
            <SharedEntityCard entity={entity} />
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
    <OriginalEntityContent
      key={`${type}:${id}`}
      type={type}
      id={Number(id)}
    />
  );
};
