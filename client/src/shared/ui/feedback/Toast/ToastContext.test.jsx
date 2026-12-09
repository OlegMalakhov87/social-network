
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

  // Появление уведомления меняет состояние провайдера и сохраняет тот же объект методов.
  expect(result.current).toBe(initialContext);
});
