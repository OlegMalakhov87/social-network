import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ToastProvider } from '../../../shared/ui';
import { Comment } from './Comment';

jest.mock('../../../shared/hooks/useExpandableText', () => ({
  useExpandableText: () => ({
    ref: { current: null },
    expanded: false,
    isOverflowing: false,
    toggle: jest.fn(),
  }),
}));

const createComment = () => ({
  id: 1,
  userId: 42,
  text: 'Исходный комментарий',
  createdAt: '2026-12-28T12:00:00.000Z',
  updatedAt: '2026-12-28T12:00:00.000Z',
  isEdited: false,
  isLiked: false,
  likesCount: 0,
});

const renderComment = (onEdit) =>
  render(
    <MemoryRouter>
      <ToastProvider>
        <Comment
          comment={createComment()}
          author={{ id: 42, name: 'Автор' }}
          currentUserId={42}
          onEdit={onEdit}
        />
      </ToastProvider>
    </MemoryRouter>
  );

const startEditing = (text) => {
  fireEvent.click(
    screen.getByRole('button', { name: 'Редактировать комментарий' })
  );

  const input = screen.getByPlaceholderText('Введите комментарий');

  fireEvent.change(input, {
    target: { value: text },
  });

  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

  return input;
};

test('Сохраняет комментарий длиной 2000 символов', async () => {
  const onEdit = jest.fn().mockResolvedValue(undefined);
  const text = 'а'.repeat(2000);

  renderComment(onEdit);
  startEditing(text);

  await waitFor(() => {
    expect(onEdit).toHaveBeenCalledWith(1, { text });
  });

  await waitFor(() => {
    expect(
      screen.queryByPlaceholderText('Введите комментарий')
    ).not.toBeInTheDocument();
  });
});

test('Не сохраняет комментарий длиннее 2000 символов', async () => {
  const onEdit = jest.fn();
  const text = 'а'.repeat(2001);

  renderComment(onEdit);
  const input = startEditing(text);

  expect(await screen.findByText('Максимум 2000 символов')).toBeInTheDocument();

  expect(onEdit).not.toHaveBeenCalled();
  expect(input).toHaveValue(text);
});

test('Сохраняет редактор открытым при ошибке API', async () => {
  const onEdit = jest.fn().mockRejectedValue(new Error('Ошибка сервера'));

  renderComment(onEdit);
  const input = startEditing('Изменённый комментарий');

  expect(await screen.findByText('Ошибка сервера')).toBeInTheDocument();

  expect(onEdit).toHaveBeenCalledWith(1, {
    text: 'Изменённый комментарий',
  });

  expect(input).toHaveValue('Изменённый комментарий');
});
