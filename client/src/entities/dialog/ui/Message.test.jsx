import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ToastProvider } from '../../../shared/ui';
import { Message } from './Message';
import style from './Message.module.css';

const createMessage = (overrides = {}) => ({
  id: 1,
  senderId: 1,
  receiverId: 2,
  content: 'Привет!',
  createDate: '2026-12-03T12:00:00.000Z',
  isRead: false,
  likesCount: 0,
  isLiked: false,
  ...overrides,
});

describe('Message', () => {
  test.each([
    ['исходящее', true, 'own'],
    ['входящее', false, 'other'],
  ])('%s сообщение использует правильные классы', (_, isOwn, alignment) => {
    render(<Message message={createMessage()} isOwn={isOwn} />);

    const wrapper = screen.getByTestId('message-wrapper');
    const bubble = screen.getByTestId('message-bubble');

    expect(wrapper).toHaveClass(style.messageWrapper, style[alignment]);

    expect(bubble).toHaveClass(style.message, style[alignment]);

    expect(bubble).not.toHaveClass(style.sharedMessage);

    expect(screen.getByText('Привет!')).toBeInTheDocument();
  });

  test('пересланная сущность имеет отдельное оформление', () => {
    const sharedEntity = {
      id: 10,
      type: 'news',
      title: 'Тестовая новость',
      text: 'Описание новости',
      stats: {},
    };

    render(
      <Message
        message={createMessage()}
        isOwn={true}
        sharedEntity={sharedEntity}
      />
    );

    const wrapper = screen.getByTestId('message-wrapper');
    const bubble = screen.getByTestId('message-bubble');

    expect(wrapper).toHaveClass(style.messageWrapper, style.own);

    expect(bubble).toHaveClass(style.message, style.sharedMessage);

    expect(screen.getByText(`↗ Переслано · Новость`)).toBeInTheDocument();
    expect(screen.getByText('Тестовая новость')).toBeInTheDocument();
  });

  test.each([
    ['post', 'Пост'],
    ['news', 'Новость'],
    ['comment', 'Комментарий'],
    ['photo', 'Фото'],
    ['video', 'Видео'],
    ['track', 'Трек'],
    ['message', 'Сообщение'],
  ])('показывает тип %s как %s', (type, label) => {
    render(
      <Message
        message={createMessage()}
        isOwn={false}
        sharedEntity={{
          id: 10,
          type,
          stats: {},
        }}
      />
    );

    expect(screen.getByText(`↗ Переслано · ${label}`)).toBeInTheDocument();
  });

  test('Сохраняет режим редактирования при ошибке API', async () => {
    const onUpdate = jest.fn().mockRejectedValue(new Error('Ошибка сервера'));

    render(
      <ToastProvider>
        <Message message={createMessage()} isOwn={true} onUpdate={onUpdate} />
      </ToastProvider>
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Редактировать сообщение',
      })
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Новый текст' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(screen.getByText('Ошибка сервера')).toBeInTheDocument();
    });

    expect(screen.getByRole('textbox')).toHaveValue('Новый текст');
    expect(onUpdate).toHaveBeenCalledWith(1, 'Новый текст');
  });

  test('Показывает ошибку при неудачном удалении', async () => {
    const onDelete = jest
      .fn()
      .mockRejectedValue(new Error('Не удалось удалить'));

    render(
      <ToastProvider>
        <Message message={createMessage()} isOwn={true} onDelete={onDelete} />
      </ToastProvider>
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Удалить сообщение',
      })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(screen.getByText('Не удалось удалить')).toBeInTheDocument();
    });

    expect(onDelete).toHaveBeenCalledWith(1);
  });

  test('Не сохраняет сообщение длиннее 2000 символов', async () => {
    const onUpdate = jest.fn();
    const content = 'а'.repeat(2001);

    render(
      <ToastProvider>
        <Message message={createMessage()} isOwn={true} onUpdate={onUpdate} />
      </ToastProvider>
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Редактировать сообщение',
      })
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: content },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(
      await screen.findByText('Максимум 2000 символов')
    ).toBeInTheDocument();

    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox')).toHaveValue(content);
  });
});
