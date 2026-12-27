import { configureStore } from '@reduxjs/toolkit';
import { act, renderHook, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';

import {
  clearChatApi,
  hideMessageApi,
  sendMessageApi,
  updateMessageApi,
} from '../../../entities/dialog';

import { useDialogsActions } from './useDialogsActions';

jest.mock('../../../entities/dialog', () => ({
  clearChatApi: jest.fn(),
  hideMessageApi: jest.fn(),
  sendMessageApi: jest.fn(),
  updateMessageApi: jest.fn(),
}));

beforeAll(() => {
  if (!global.crypto?.randomUUID) {
    Object.defineProperty(global, 'crypto', {
      value: {
        randomUUID: () => '00000000-0000-4000-8000-000000000001',
      },
      configurable: true,
      writable: true,
    });
  }
});

beforeEach(() => {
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
    getSharedEntityRequestId: jest.fn(),
    bindSharedEntityReceiver: jest.fn(() => true),
    getSharedEntityStatus: jest.fn(),
    setSharedEntityStatus: jest.fn(),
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
        callbacks.getSharedEntityRequestId,
        callbacks.bindSharedEntityReceiver,
        callbacks.getSharedEntityStatus,
        callbacks.setSharedEntityStatus,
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

describe('Пересылка общей сущности', () => {
  const sharedEntity = JSON.stringify({
    type: 'post',
    id: 15,
  });

  const serverMessage = {
    id: 100,
    content: sharedEntity,
    senderId: 7,
    receiverId: 42,
  };
  const clientRequestId = '00000000-0000-4000-8000-000000000001';

  test('успешная отправка удаляет сохранённую сущность', async () => {
    sendMessageApi.mockResolvedValue(serverMessage);

    const {
      result,
      getSharedEntity,
      getSharedEntityRequestId,
      getSharedEntityStatus,
      bindSharedEntityReceiver,
      setSharedEntityStatus,
      addOptimistic,
      replaceOptimistic,
      clearSharedEntity,
      refetchDialogs,
    } = renderActions();

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityRequestId.mockReturnValue(clientRequestId);
    getSharedEntityStatus.mockReturnValue('pending');

    await act(async () => {
      await expect(result.current.sendSharedEntity(42)).resolves.toBe(true);
    });

    expect(bindSharedEntityReceiver).toHaveBeenCalledWith(42);

    await waitFor(() => {
      expect(refetchDialogs).toHaveBeenCalledTimes(1);
    });

    expect(sendMessageApi).toHaveBeenCalledWith(
      42,
      sharedEntity,
      clientRequestId
    );

    expect(addOptimistic).toHaveBeenCalledWith(
      expect.objectContaining({
        content: sharedEntity,
        senderId: 7,
        receiverId: 42,
      })
    );

    expect(replaceOptimistic).toHaveBeenCalledWith(
      expect.stringMatching(/^temp-/),
      serverMessage
    );

    expect(setSharedEntityStatus).toHaveBeenCalledWith('sending');
    expect(clearSharedEntity).toHaveBeenCalledTimes(1);
  });

  test('при ошибке сохраняет сущность и устанавливает failed', async () => {
    sendMessageApi.mockRejectedValue(new Error('Network Error'));

    const {
      result,
      getSharedEntity,
      getSharedEntityRequestId,
      getSharedEntityStatus,
      setSharedEntityStatus,
      replaceOptimistic,
      clearSharedEntity,
      refetchDialogs,
    } = renderActions();

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityStatus.mockReturnValue('pending');
    getSharedEntityRequestId.mockReturnValue(clientRequestId);

    await act(async () => {
      await expect(result.current.sendSharedEntity(42)).rejects.toMatchObject({
        message: 'Network Error',
      });
    });

    expect(replaceOptimistic).toHaveBeenLastCalledWith(
      expect.stringMatching(/^temp-/),
      null
    );

    expect(refetchDialogs).not.toHaveBeenCalled();
    expect(setSharedEntityStatus).toHaveBeenNthCalledWith(1, 'sending');
    expect(setSharedEntityStatus).toHaveBeenLastCalledWith('failed');

    expect(clearSharedEntity).not.toHaveBeenCalled();
  });

  test('не повторяет неудачную отправку автоматически', async () => {
    const {
      result,
      getSharedEntity,
      getSharedEntityStatus,
      getSharedEntityRequestId,
      addOptimistic,
    } = renderActions();

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityStatus.mockReturnValue('failed');
    getSharedEntityRequestId.mockReturnValue(clientRequestId);

    await act(async () => {
      await expect(result.current.sendSharedEntity(42)).resolves.toBe(false);
    });

    expect(sendMessageApi).not.toHaveBeenCalled();
    expect(addOptimistic).not.toHaveBeenCalled();
  });

  test('разрешает повторную отправку после ошибки', async () => {
    sendMessageApi.mockResolvedValue(serverMessage);

    const {
      result,
      getSharedEntity,
      getSharedEntityStatus,
      getSharedEntityRequestId,
      setSharedEntityStatus,
      clearSharedEntity,
      refetchDialogs,
    } = renderActions();

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityStatus.mockReturnValue('failed');
    getSharedEntityRequestId.mockReturnValue(clientRequestId);

    await act(async () => {
      await expect(
        result.current.sendSharedEntity(42, { retry: true })
      ).resolves.toBe(true);
    });

    await waitFor(() => {
      expect(refetchDialogs).toHaveBeenCalledTimes(1);
    });

    expect(sendMessageApi).toHaveBeenCalledWith(
      42,
      sharedEntity,
      clientRequestId
    );
    expect(setSharedEntityStatus).toHaveBeenCalledWith('sending');
    expect(clearSharedEntity).toHaveBeenCalledTimes(1);
  });

  test('не запускает вторую отправку при активном запросе', async () => {
    const {
      result,
      getSharedEntity,
      getSharedEntityStatus,
      getSharedEntityRequestId,
      addOptimistic,
    } = renderActions();

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityStatus.mockReturnValue('sending');
    getSharedEntityRequestId.mockReturnValue(clientRequestId);

    await act(async () => {
      await expect(result.current.sendSharedEntity(42)).resolves.toBe(false);
    });

    expect(sendMessageApi).not.toHaveBeenCalled();
    expect(addOptimistic).not.toHaveBeenCalled();
  });

  test('не отправляет сущность без идентификатора запроса', async () => {
    const {
      result,
      getSharedEntity,
      getSharedEntityRequestId,
      setSharedEntityStatus,
      addOptimistic,
    } = renderActions();

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityRequestId.mockReturnValue(null);

    await act(async () => {
      await expect(result.current.sendSharedEntity(42)).resolves.toBe(false);
    });

    expect(sendMessageApi).not.toHaveBeenCalled();
    expect(addOptimistic).not.toHaveBeenCalled();
    expect(setSharedEntityStatus).not.toHaveBeenCalled();
  });

  test('не повторяет пересылку другому получателю', async () => {
    const {
      result,
      getSharedEntity,
      getSharedEntityRequestId,
      getSharedEntityStatus,
      bindSharedEntityReceiver,
      setSharedEntityStatus,
      addOptimistic,
      clearSharedEntity,
    } = renderActions();

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityRequestId.mockReturnValue(clientRequestId);
    getSharedEntityStatus.mockReturnValue('failed');

    // Материал уже закреплён за другим получателем.
    bindSharedEntityReceiver.mockReturnValue(false);

    await act(async () => {
      await expect(
        result.current.sendSharedEntity(42, { retry: true })
      ).resolves.toBe(false);
    });

    expect(bindSharedEntityReceiver).toHaveBeenCalledWith(42);
    expect(sendMessageApi).not.toHaveBeenCalled();
    expect(addOptimistic).not.toHaveBeenCalled();
    expect(setSharedEntityStatus).not.toHaveBeenCalled();
    expect(clearSharedEntity).not.toHaveBeenCalled();
  });

  test('ошибка старого запроса не меняет состояние нового материала', async () => {
    let rejectRequest;

    sendMessageApi.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          rejectRequest = reject;
        })
    );

    const {
      result,
      getSharedEntity,
      getSharedEntityRequestId,
      getSharedEntityStatus,
      setSharedEntityStatus,
      clearSharedEntity,
    } = renderActions();

    const nextRequestId = '00000000-0000-4000-8000-000000000002';

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityStatus.mockReturnValue('pending');
    getSharedEntityRequestId
      .mockReturnValueOnce(clientRequestId)
      .mockReturnValue(nextRequestId);

    let sendPromise;

    act(() => {
      sendPromise = result.current.sendSharedEntity(42);
    });

    await act(async () => {
      rejectRequest(new Error('Network Error'));

      await expect(sendPromise).rejects.toMatchObject({
        message: 'Network Error',
      });
    });

    expect(setSharedEntityStatus).toHaveBeenCalledWith('sending');
    expect(setSharedEntityStatus).not.toHaveBeenCalledWith('failed');
    expect(clearSharedEntity).not.toHaveBeenCalled();
  });

  test('успех старого запроса не удаляет новый материал', async () => {
    let resolveRequest;

    sendMessageApi.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        })
    );

    const {
      result,
      getSharedEntity,
      getSharedEntityRequestId,
      getSharedEntityStatus,
      replaceOptimistic,
      clearSharedEntity,
    } = renderActions();

    const nextRequestId = '00000000-0000-4000-8000-000000000002';

    getSharedEntity.mockReturnValue(sharedEntity);
    getSharedEntityStatus.mockReturnValue('pending');
    getSharedEntityRequestId
      .mockReturnValueOnce(clientRequestId)
      .mockReturnValue(nextRequestId);

    let sendPromise;

    act(() => {
      sendPromise = result.current.sendSharedEntity(42);
    });

    await act(async () => {
      resolveRequest(serverMessage);

      await expect(sendPromise).resolves.toBe(true);
    });

    expect(replaceOptimistic).toHaveBeenCalledWith(
      expect.stringMatching(/^temp-/),
      serverMessage
    );

    expect(clearSharedEntity).not.toHaveBeenCalled();
  });
});
