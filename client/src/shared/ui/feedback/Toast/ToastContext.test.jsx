
import { act, renderHook } from '@testing-library/react';

import { ToastProvider, useToast } from './ToastContext';

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

test('методы уведомлений сохраняют ссылочную идентичность', () => {
  jest.useFakeTimers();

  const { result } = renderHook(() => useToast(), {
    wrapper: ToastProvider,
  });

  const initialContext = result.current;

  act(() => {
    result.current.error('Тестовое сообщение');
  });

  // Появление уведомления изменяет состояние ToastProvider,
  // но не должно создавать новый объект методов.
  expect(result.current).toBe(initialContext);
});
