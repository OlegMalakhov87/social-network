import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ToastProvider } from '../../../shared/ui';
import { CommentForm } from './CommentForm';

test('Отправляет комментарий длиной 2000 символов', async () => {
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  const text = 'а'.repeat(2000);

  render(
    <ToastProvider>
      <CommentForm onSubmit={onSubmit} currentUser={{ id: 1 }} />
    </ToastProvider>
  );

  fireEvent.change(
    screen.getByPlaceholderText('Что вы думаете по этому поводу?'),
    { target: { value: text } }
  );

  fireEvent.click(
    screen.getByRole('button', { name: 'Отправить комментарий' })
  );

  await waitFor(() => {
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ text }));
  });
});

test('Не отправляет комментарий длиннее 2000 символов', async () => {
  const onSubmit = jest.fn();
  const text = 'а'.repeat(2001);

  render(
    <ToastProvider>
      <CommentForm onSubmit={onSubmit} currentUser={{ id: 1 }} />
    </ToastProvider>
  );

  fireEvent.change(
    screen.getByPlaceholderText('Что вы думаете по этому поводу?'),
    { target: { value: text } }
  );

  fireEvent.click(
    screen.getByRole('button', { name: 'Отправить комментарий' })
  );

  expect(await screen.findByText('Максимум 2000 символов')).toBeInTheDocument();

  expect(onSubmit).not.toHaveBeenCalled();
});

test('Сохраняет введённый текст при ошибке отправки', async () => {
  const onSubmit = jest.fn().mockRejectedValue(new Error('Ошибка сервера'));

  render(
    <ToastProvider>
      <CommentForm onSubmit={onSubmit} currentUser={{ id: 1 }} />
    </ToastProvider>
  );

  const input = screen.getByPlaceholderText('Что вы думаете по этому поводу?');

  fireEvent.change(input, {
    target: { value: 'Новый комментарий' },
  });

  fireEvent.click(
    screen.getByRole('button', { name: 'Отправить комментарий' })
  );

  expect(await screen.findByText('Ошибка сервера')).toBeInTheDocument();

  expect(input).toHaveValue('Новый комментарий');
});

test('Отправляет комментарий по Enter', async () => {
  const onSubmit = jest.fn().mockResolvedValue(undefined);

  render(
    <ToastProvider>
      <CommentForm onSubmit={onSubmit} currentUser={{ id: 1 }} />
    </ToastProvider>
  );

  const input = screen.getByPlaceholderText('Что вы думаете по этому поводу?');

  fireEvent.change(input, {
    target: { value: 'Комментарий по Enter' },
  });

  fireEvent.keyDown(input, {
    key: 'Enter',
    code: 'Enter',
  });

  await waitFor(() => {
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Комментарий по Enter' })
    );
  });
});

test('Shift+Enter не отправляет комментарий', () => {
  const onSubmit = jest.fn();

  render(
    <ToastProvider>
      <CommentForm onSubmit={onSubmit} currentUser={{ id: 1 }} />
    </ToastProvider>
  );

  const input = screen.getByPlaceholderText('Что вы думаете по этому поводу?');

  fireEvent.change(input, {
    target: { value: 'Первая строка' },
  });

  fireEvent.keyDown(input, {
    key: 'Enter',
    code: 'Enter',
    shiftKey: true,
  });

  expect(onSubmit).not.toHaveBeenCalled();
});
