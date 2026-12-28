import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ToastProvider } from '../../../shared/ui';
import { MessageForm } from './MessageForm';

test('Не очищает текст, если отправка не выполнена', async () => {
  const onSubmit = jest.fn().mockResolvedValue(false);

  render(
    <ToastProvider>
      <MessageForm partnerId={42} onSubmit={onSubmit} />
    </ToastProvider>
  );

  const input = screen.getByPlaceholderText('Написать сообщение...');

  fireEvent.change(input, {
    target: { value: 'Привет!' },
  });

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Отправить сообщение',
    })
  );

  await waitFor(() => {
    expect(screen.getByText('Сообщение не отправлено')).toBeInTheDocument();
  });

  expect(input).toHaveValue('Привет!');
  expect(onSubmit).toHaveBeenCalledWith(42, 'Привет!');
});

test('Очищает поле после успешной отправки', async () => {
  const onSubmit = jest.fn().mockResolvedValue(true);

  render(
    <ToastProvider>
      <MessageForm partnerId={42} onSubmit={onSubmit} />
    </ToastProvider>
  );

  const input = screen.getByPlaceholderText('Написать сообщение...');

  fireEvent.change(input, {
    target: { value: 'Привет!' },
  });

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Отправить сообщение',
    })
  );

  await waitFor(() => {
    expect(onSubmit).toHaveBeenCalledWith(42, 'Привет!');
  });

  await waitFor(() => {
    expect(input).toHaveValue('');
  });
});

test('Отправляет сообщение длиной 2000 символов', async () => {
  const onSubmit = jest.fn().mockResolvedValue(true);
  const content = 'а'.repeat(2000);

  render(
    <ToastProvider>
      <MessageForm partnerId={42} onSubmit={onSubmit} />
    </ToastProvider>
  );

  fireEvent.change(screen.getByPlaceholderText('Написать сообщение...'), {
    target: { value: content },
  });

  fireEvent.click(screen.getByRole('button', { name: 'Отправить сообщение' }));

  await waitFor(() => {
    expect(onSubmit).toHaveBeenCalledWith(42, content);
  });
});

test('Не отправляет сообщение длиннее 2000 символов', async () => {
  const onSubmit = jest.fn();

  render(
    <ToastProvider>
      <MessageForm partnerId={42} onSubmit={onSubmit} />
    </ToastProvider>
  );

  fireEvent.change(screen.getByPlaceholderText('Написать сообщение...'), {
    target: { value: 'а'.repeat(2001) },
  });

  fireEvent.click(screen.getByRole('button', { name: 'Отправить сообщение' }));

  expect(await screen.findByText('Максимум 2000 символов')).toBeInTheDocument();

  expect(onSubmit).not.toHaveBeenCalled();
});
