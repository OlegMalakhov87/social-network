import { configureStore } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';

import { updateMessageApi } from '../../../entities/dialog';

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

test('Редактирование обновляет существующее сообщение, не удаляя его', async () => {
  const serverMessage = {
    id: 42,
    content: 'Исправленный текст',
    isEdited: true,
    updatedAt: '2026-12-11T12:00:00.000Z',
  };

  updateMessageApi.mockResolvedValue(serverMessage);

  const updateMessageInState = jest.fn();
  const replaceOptimistic = jest.fn();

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
        jest.fn(),
        replaceOptimistic,
        jest.fn(),
        updateMessageInState,
        jest.fn(),
        jest.fn(),
        jest.fn(),
        jest.fn()
      ),
    { wrapper }
  );

  await act(async () => {
    await result.current.updateMessage(42, 'Исправленный текст');
  });

  expect(updateMessageApi).toHaveBeenCalledWith(42, 'Исправленный текст');

  expect(updateMessageInState).toHaveBeenLastCalledWith(42, serverMessage);

  expect(replaceOptimistic).not.toHaveBeenCalled();
});
