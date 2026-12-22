import { configureStore } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';

import {
  clearChatApi,
  hideMessageApi,
  updateMessageApi,
} from '../../../entities/dialog';

import { useDialogsActions } from './useDialogsActions';

jest.mock('../../../entities/dialog', () => ({
  clearChatApi: jest.fn(),
  hideMessageApi: jest.fn(),
  sendMessageApi: jest.fn(),
  updateMessageApi: jest.fn(),
}));

afterEach(() => {
  jest.clearAllMocks();
});

const renderActions = () => {
  const callbacks = {
    addOptimistic: jest.fn(),
    replaceOptimistic: jest.fn(),
    removeOptimistic: jest.fn(),
    updateMessageInState: jest.fn(),
    refetchDialogs: jest.fn(),
    refetchMessages: jest.fn(),
    getSharedEntity: jest.fn(),
    clearSharedEntity: jest.fn(),
  };

  const store = configureStore({
    reducer: {
      auth: (state = { user: { id: 7 } }) => state,
    },
  });

  const wrapper = ({ children }) => (
    <Provider store={store}>{children}</Provider>
  );

  const { result } = renderHook(
    () =>
      useDialogsActions(
        callbacks.addOptimistic,
        callbacks.replaceOptimistic,
        callbacks.removeOptimistic,
        callbacks.updateMessageInState,
        callbacks.refetchDialogs,
        callbacks.refetchMessages,
        callbacks.getSharedEntity,
        callbacks.clearSharedEntity
      ),
    { wrapper }
  );

  return { result, ...callbacks };
};

test('Редактирование обновляет существующее сообщение, не удаляя его', async () => {
  const serverMessage = {
    id: 42,
    content: 'Исправленный текст',
    isEdited: true,
    updatedAt: '2026-12-11T12:00:00.000Z',
  };

  updateMessageApi.mockResolvedValue(serverMessage);

  const { result, updateMessageInState, replaceOptimistic } = renderActions();

  await act(async () => {
    await result.current.updateMessage(42, 'Исправленный текст');
  });

  expect(updateMessageApi).toHaveBeenCalledWith(42, 'Исправленный текст');

  expect(updateMessageInState).toHaveBeenLastCalledWith(42, serverMessage);

  expect(replaceOptimistic).not.toHaveBeenCalled();
});

test('Не изменяет сообщение при ошибке редактирования', async () => {
  updateMessageApi.mockRejectedValue(new Error('Network Error'));

  const { result, updateMessageInState, refetchMessages } = renderActions();

  await act(async () => {
    await expect(
      result.current.updateMessage(42, 'Новый текст')
    ).rejects.toMatchObject({
      message: 'Network Error',
    });
  });

  expect(updateMessageInState).not.toHaveBeenCalled();
  expect(refetchMessages).not.toHaveBeenCalled();
});

test('Не скрывает сообщение при ошибке удаления', async () => {
  hideMessageApi.mockRejectedValue(new Error('Network Error'));

  const { result, removeOptimistic, refetchMessages } = renderActions();

  await act(async () => {
    await expect(result.current.deleteMessage(42)).rejects.toMatchObject({
      message: 'Network Error',
    });
  });

  expect(removeOptimistic).not.toHaveBeenCalled();
  expect(refetchMessages).not.toHaveBeenCalled();
});

test('Очищает переписку и обновляет сообщения и диалоги', async () => {
  clearChatApi.mockResolvedValue({});

  const { result, refetchDialogs, refetchMessages } = renderActions();

  await act(async () => {
    await expect(result.current.clearChat(42)).resolves.toBe(true);
  });

  expect(clearChatApi).toHaveBeenCalledWith(42);
  expect(refetchMessages).toHaveBeenCalledTimes(1);
  expect(refetchDialogs).toHaveBeenCalledTimes(1);
});

test('Обновляет данные и пробрасывает ошибку при неудачной очистке', async () => {
  clearChatApi.mockRejectedValue(new Error('Network Error'));

  const { result, refetchDialogs, refetchMessages } = renderActions();

  await act(async () => {
    await expect(result.current.clearChat(42)).rejects.toMatchObject({
      message: 'Network Error',
    });
  });

  expect(clearChatApi).toHaveBeenCalledWith(42);
  expect(refetchMessages).toHaveBeenCalledTimes(1);
  expect(refetchDialogs).toHaveBeenCalledTimes(1);
});
