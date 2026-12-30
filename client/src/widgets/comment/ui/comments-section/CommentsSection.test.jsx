import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { useFetchComments } from '../../../../features/comments';
import { ToastProvider } from '../../../../shared/ui';
import { CommentsSection } from './CommentsSection';

jest.mock('../../../../features/comments/model/useFetchComments', () => ({
  useFetchComments: jest.fn(),
}));

jest.mock('../comments-list/CommentsList', () => ({
  CommentsList: ({ error, loadMore, comments }) => (
    <>
      {error && (
        <button type="button" onClick={loadMore}>
          Повторить загрузку
        </button>
      )}

      {comments.length > 0 && !error && (
        <button type="button" onClick={loadMore}>
          Загрузить старые
        </button>
      )}
    </>
  ),
}));

const createFetchResult = () => ({
  comments: [],
  toggleLike: jest.fn(),
  addComment: jest.fn().mockResolvedValue(undefined),
  updateComment: jest.fn(),
  deleteComment: jest.fn(),
  isLoading: false,
  isLoadingMore: false,
  hasMore: false,
  error: null,
  loadMore: jest.fn(),
  refetch: jest.fn(),
});

const createSection = (isOpen = true, targetId = 42, commentsCount) => (
  <ToastProvider>
    <CommentsSection
      isOpen={isOpen}
      targetType="posts"
      targetId={targetId}
      commentsCount={commentsCount}
      currentUser={{ id: 7 }}
      onChange={jest.fn()}
      onClose={jest.fn()}
    />
  </ToastProvider>
);

const renderSection = (isOpen = true) => render(createSection(isOpen));

beforeEach(() => {
  jest.clearAllMocks();
  useFetchComments.mockImplementation(() => createFetchResult());
});

test('Не загружает комментарии при закрытой панели', () => {
  renderSection(false);

  expect(useFetchComments).not.toHaveBeenCalled();
  expect(
    screen.queryByRole('dialog', { name: 'Комментарии' })
  ).not.toBeInTheDocument();
});

test('Передаёт цель и сортировку в загрузку комментариев', () => {
  renderSection();

  expect(
    screen.getByRole('dialog', { name: 'Комментарии' })
  ).toBeInTheDocument();

  expect(useFetchComments).toHaveBeenCalledWith(
    expect.objectContaining({
      targetType: 'posts',
      targetId: 42,
      currentUserId: 7,
      sortKey: 'dateDesc',
    })
  );

  fireEvent.click(screen.getByRole('button', { name: 'Выбрать сортировку' }));

  fireEvent.click(screen.getByRole('option', { name: 'Сначала старые' }));

  expect(useFetchComments).toHaveBeenLastCalledWith(
    expect.objectContaining({
      targetType: 'posts',
      targetId: 42,
      sortKey: 'dateAsc',
    })
  );
});

test('Передаёт новый комментарий обработчику создания', async () => {
  const addComment = jest.fn().mockResolvedValue(undefined);

  useFetchComments.mockReturnValue({
    ...createFetchResult(),
    addComment,
  });

  renderSection();

  fireEvent.change(
    screen.getByPlaceholderText('Что вы думаете по этому поводу?'),
    { target: { value: 'Тестовый комментарий' } }
  );

  fireEvent.click(
    screen.getByRole('button', { name: 'Отправить комментарий' })
  );

  await waitFor(() => {
    expect(addComment).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Тестовый комментарий',
      })
    );
  });

  await waitFor(() => {
    expect(
      screen.getByPlaceholderText('Что вы думаете по этому поводу?')
    ).toHaveValue('');
  });

  await waitFor(() => {
    expect(
      screen.getByRole('button', { name: 'Отправить комментарий' })
    ).toBeEnabled();
  });
});

test('Позволяет повторить загрузку старых комментариев после ошибки', () => {
  const loadMore = jest.fn();

  useFetchComments.mockReturnValue({
    ...createFetchResult(),
    comments: [],
    isLoading: true,
    hasMore: true,
    loadMore,
  });

  const { rerender } = renderSection();

  useFetchComments.mockReturnValue({
    ...createFetchResult(),
    comments: [{ id: 1 }],
    isLoading: false,
    hasMore: true,
    error: new Error('Ошибка загрузки истории'),
    loadMore,
  });

  rerender(createSection());

  fireEvent.click(screen.getByRole('button', { name: 'Повторить загрузку' }));

  expect(loadMore).toHaveBeenCalledTimes(1);
});

test('Сохраняет позицию прокрутки после загрузки старых комментариев', () => {
  const loadMore = jest.fn();

  const createResult = (comments, isLoading, isLoadingMore = false) => ({
    ...createFetchResult(),
    comments,
    isLoading,
    isLoadingMore,
    hasMore: true,
    loadMore,
  });

  useFetchComments.mockReturnValue(createResult([], true));

  const { rerender } = renderSection();

  const scrollContainer = screen.getByTestId('comments-scroll-container');

  let scrollHeight = 500;

  Object.defineProperty(scrollContainer, 'scrollHeight', {
    configurable: true,
    get: () => scrollHeight,
  });

  Object.defineProperty(scrollContainer, 'clientHeight', {
    configurable: true,
    value: 200,
  });

  // Первая загрузка показывает последние комментарии.
  useFetchComments.mockReturnValue(createResult([{ id: 2 }, { id: 3 }], false));

  rerender(createSection());

  expect(scrollContainer.scrollTop).toBe(300);

  // Пользователь прокручивает список вверх.
  scrollContainer.scrollTop = 50;
  fireEvent.scroll(scrollContainer);

  fireEvent.click(screen.getByRole('button', { name: 'Загрузить старые' }));

  expect(loadMore).toHaveBeenCalledTimes(1);

  // Начинается загрузка предыдущей страницы.
  useFetchComments.mockReturnValue(
    createResult([{ id: 2 }, { id: 3 }], false, true)
  );

  rerender(createSection());

  // Старая история увеличивает высоту списка.
  scrollHeight = 720;

  useFetchComments.mockReturnValue(
    createResult([{ id: 1 }, { id: 2 }, { id: 3 }], false)
  );

  rerender(createSection());

  // 50 + (720 - 500) = 270.
  expect(scrollContainer.scrollTop).toBe(270);
});

test('Сбрасывает сортировку при переходе к другой карточке', () => {
  const { rerender } = renderSection();

  fireEvent.click(screen.getByRole('button', { name: 'Выбрать сортировку' }));

  fireEvent.click(screen.getByRole('option', { name: 'Сначала старые' }));

  expect(useFetchComments).toHaveBeenLastCalledWith(
    expect.objectContaining({
      targetId: 42,
      sortKey: 'dateAsc',
    })
  );

  rerender(createSection(true, 43));

  expect(useFetchComments).toHaveBeenLastCalledWith(
    expect.objectContaining({
      targetId: 43,
      sortKey: 'dateDesc',
    })
  );

  rerender(createSection(true, 42));

  expect(useFetchComments).toHaveBeenLastCalledWith(
    expect.objectContaining({
      targetId: 42,
      sortKey: 'dateDesc',
    })
  );
});

test('Показывает и обновляет количество комментариев в заголовке', () => {
  const { rerender } = render(createSection(true, 42, 0));

  expect(screen.getByText('0')).toBeInTheDocument();

  rerender(createSection(true, 42, 7));

  expect(screen.getByText('7')).toBeInTheDocument();
  expect(
    screen.getByRole('dialog', { name: 'Комментарии' })
  ).toBeInTheDocument();
});
