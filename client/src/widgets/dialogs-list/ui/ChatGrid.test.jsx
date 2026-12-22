import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ChatGrid } from './ChatGrid';

const mockNotifyError = jest.fn();
const mockNotifySuccess = jest.fn();

jest.mock('../../../entities/dialog', () => ({
  Message: ({ message }) => <div>{message.content}</div>,
}));

jest.mock('../../../entities/shared-entity', () => ({
  normalizeSharedMessage: jest.fn(),
}));

jest.mock('../../../features/dialogs', () => ({
  MessageForm: () => <form />,
}));

jest.mock('../../../features/shared-entities', () => ({
  useShareEntity: () => ({
    shareEntity: jest.fn(),
  }),
}));

jest.mock('../../../shared/hooks', () => ({
  useInfiniteScrollTrigger: () => jest.fn(),
  useNotify: () => ({
    error: mockNotifyError,
    success: mockNotifySuccess,
  }),
}));

jest.mock('../../../shared/ui', () => ({
  ConfirmDialog: ({
    isOpen,
    onClose,
    onConfirm,
    title,
    description,
    confirmText,
    cancelText,
    loading,
  }) =>
    isOpen ? (
      <div role="dialog" aria-label={title} aria-busy={loading}>
        <p>{description}</p>

        <button type="button" onClick={onClose} disabled={loading}>
          {cancelText}
        </button>

        <button type="button" onClick={onConfirm} disabled={loading}>
          {confirmText}
        </button>
      </div>
    ) : null,

  ContentState: ({ children }) => <div>{children}</div>,
  EntityHeader: ({ children }) => <header>{children}</header>,
  EntityMeta: () => <div />,
  IconButton: ({ onClick, ariaLabel }) => (
    <button type="button" onClick={onClick} aria-label={ariaLabel} />
  ),
  InfiniteScrollFooter: () => <div />,
}));

const visibilityStateDescriptor = Object.getOwnPropertyDescriptor(
  document,
  'visibilityState'
);

/**
 * Устанавливает состояние видимости документа.
 *
 * @param {string} value - Состояние видимости
 * @returns {void}
 */
const setVisibilityState = (value) => {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value,
  });
};

/**
 * Создаёт свойства тестового компонента.
 *
 * @param {Object} overrides - Переопределяемые свойства
 * @returns {Object} Свойства ChatGrid
 */
const createProps = (overrides = {}) => ({
  messages: [
    {
      id: 1,
      senderId: 7,
      receiverId: 42,
      content: 'Привет',
      createdAt: '2026-12-22T10:00:00.000Z',
    },
  ],
  currentUserId: 42,
  selectedUser: {
    id: 7,
    name: 'Собеседник',
    avatarUrl: null,
  },
  isLoadingMessages: false,
  isLoadingMore: false,
  hasMore: false,
  messagesError: null,
  userError: null,
  loadMore: jest.fn(),
  onRetry: jest.fn(),
  isLoadingUser: false,
  onSendMessage: jest.fn(),
  onDeleteMessage: jest.fn(),
  onUpdateMessage: jest.fn(),
  onToggleLike: jest.fn(),
  onBack: jest.fn(),
  onPlayMedia: jest.fn(),
  markAsRead: jest.fn(),
  onClearChat: jest.fn(),
  partnerOnline: false,
  ...overrides,
});

/**
 * Отображает ChatGrid в тестовом маршрутизаторе.
 *
 * @param {Object} props - Свойства компонента
 * @returns {Object} Результат рендера
 */
const renderChat = (props = {}) =>
  render(
    <MemoryRouter>
      <ChatGrid {...createProps(props)} />
    </MemoryRouter>
  );

beforeEach(() => {
  jest.clearAllMocks();
  setVisibilityState('visible');
});

afterEach(() => {
  if (visibilityStateDescriptor) {
    Object.defineProperty(
      document,
      'visibilityState',
      visibilityStateDescriptor
    );
  } else {
    delete document.visibilityState;
  }
});

describe('ChatGrid: отметка прочтения', () => {
  test('отмечает сообщения прочитанными в активной вкладке', () => {
    const markAsRead = jest.fn();

    renderChat({ markAsRead });

    expect(markAsRead).toHaveBeenCalledTimes(1);
  });

  test('не отмечает сообщения прочитанными в фоновой вкладке', () => {
    setVisibilityState('hidden');

    const markAsRead = jest.fn();

    renderChat({ markAsRead });

    expect(markAsRead).not.toHaveBeenCalled();
  });

  test('отмечает сообщения прочитанными после возвращения на вкладку', () => {
    setVisibilityState('hidden');

    const markAsRead = jest.fn();

    renderChat({ markAsRead });

    expect(markAsRead).not.toHaveBeenCalled();

    setVisibilityState('visible');

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(markAsRead).toHaveBeenCalledTimes(1);
  });

  test('не отмечает сообщения без открытой переписки', () => {
    const markAsRead = jest.fn();

    renderChat({
      messages: [],
      markAsRead,
    });

    expect(markAsRead).not.toHaveBeenCalled();
  });

  test('не отмечает сообщения без выбранного собеседника', () => {
    const markAsRead = jest.fn();

    renderChat({
      selectedUser: null,
      markAsRead,
    });

    expect(markAsRead).not.toHaveBeenCalled();
  });

  test('удаляет обработчик visibilitychange при размонтировании', () => {
    setVisibilityState('hidden');

    const markAsRead = jest.fn();

    const { unmount } = renderChat({ markAsRead });

    unmount();

    setVisibilityState('visible');

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(markAsRead).not.toHaveBeenCalled();
  });
});

describe('ChatGrid: очистка переписки', () => {
  test('запрашивает подтверждение перед очисткой', () => {
    const onClearChat = jest.fn();

    renderChat({ onClearChat });

    fireEvent.click(screen.getByRole('button', { name: 'Очистить чат' }));

    expect(
      screen.getByRole('dialog', {
        name: 'Очистить переписку?',
      })
    ).toBeInTheDocument();

    expect(onClearChat).not.toHaveBeenCalled();
  });

  test('отменяет очистку без обращения к серверу', () => {
    const onClearChat = jest.fn();

    renderChat({ onClearChat });

    fireEvent.click(screen.getByRole('button', { name: 'Очистить чат' }));

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));

    expect(onClearChat).not.toHaveBeenCalled();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('очищает переписку после подтверждения', async () => {
    const onClearChat = jest.fn().mockResolvedValue(true);

    renderChat({ onClearChat });

    fireEvent.click(screen.getByRole('button', { name: 'Очистить чат' }));

    fireEvent.click(screen.getByRole('button', { name: 'Очистить' }));

    await waitFor(() => {
      expect(onClearChat).toHaveBeenCalledWith(7);
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  test('показывает ошибку и оставляет окно открытым при сбое', async () => {
    const onClearChat = jest.fn().mockRejectedValue(new Error('Network Error'));

    renderChat({ onClearChat });

    fireEvent.click(screen.getByRole('button', { name: 'Очистить чат' }));

    fireEvent.click(screen.getByRole('button', { name: 'Очистить' }));

    await waitFor(() => {
      expect(mockNotifyError).toHaveBeenCalledWith('Network Error');
    });

    expect(
      screen.getByRole('dialog', {
        name: 'Очистить переписку?',
      })
    ).toBeInTheDocument();
  });
});
