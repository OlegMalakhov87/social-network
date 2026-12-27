import { act, renderHook } from '@testing-library/react';

import { useShareEntity } from './useShareEntity';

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
  sessionStorage.clear();
});

test('сохраняет нормализованную сущность и устанавливает статус pending', () => {
  const normalizeFn = jest.fn((entity) => ({
    type: entity.type,
    id: entity.id,
  }));

  const onSuccess = jest.fn();

  const { result } = renderHook(() =>
    useShareEntity({ normalizeFn, onSuccess })
  );

  const entity = { type: 'post', id: 15 };
  const normalized = { type: 'post', id: 15 };

  act(() => {
    result.current.shareEntity(entity);
  });

  expect(normalizeFn).toHaveBeenCalledWith(entity);

  expect(result.current.getSharedEntity()).toBe(JSON.stringify(normalized));

  expect(result.current.getSharedEntityStatus()).toBe('pending');

  expect(onSuccess).toHaveBeenCalledWith(normalized);
});

test('возвращает sending во время активной отправки', () => {
  const { result } = renderHook(() => useShareEntity({}));

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
    result.current.setSharedEntityStatus('sending');
  });

  expect(result.current.getSharedEntityStatus()).toBe('sending');

  act(() => {
    result.current.setSharedEntityStatus('failed');
  });

  expect(result.current.getSharedEntityStatus()).toBe('failed');
});

test('считает отправку неудачной после перезапуска приложения', () => {
  sessionStorage.setItem(
    'sharedEntity',
    JSON.stringify({ type: 'post', id: 15 })
  );

  sessionStorage.setItem(
    'sharedEntity:status',
    JSON.stringify({
      status: 'sending',
      runtimeId: 'previous-runtime',
    })
  );

  const { result } = renderHook(() => useShareEntity({}));

  expect(result.current.getSharedEntity()).toBe(
    JSON.stringify({ type: 'post', id: 15 })
  );

  expect(result.current.getSharedEntityStatus()).toBe('failed');
});

test('считает старую сохранённую сущность ожидающей отправки', () => {
  sessionStorage.setItem(
    'sharedEntity',
    JSON.stringify({ type: 'post', id: 15 })
  );

  const { result } = renderHook(() => useShareEntity({}));

  expect(result.current.getSharedEntityStatus()).toBe('pending');
});

test('удаляет сущность вместе с состоянием пересылки', () => {
  const { result } = renderHook(() => useShareEntity({}));

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
    result.current.setSharedEntityStatus('failed');
    result.current.clearSharedEntity();
  });

  expect(result.current.getSharedEntity()).toBeNull();
  expect(result.current.getSharedEntityStatus()).toBeNull();
});

test('создаёт и сохраняет идентификатор запроса', () => {
  const { result } = renderHook(() => useShareEntity({}));

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
  });

  const requestId = result.current.getSharedEntityRequestId();

  expect(requestId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );

  expect(result.current.getSharedEntityRequestId()).toBe(requestId);
});

test('сохраняет идентификатор при повторной отправке', () => {
  const { result } = renderHook(() => useShareEntity({}));

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
  });

  const requestId = result.current.getSharedEntityRequestId();

  act(() => {
    result.current.setSharedEntityStatus('sending');
    result.current.setSharedEntityStatus('failed');
  });

  expect(result.current.getSharedEntityRequestId()).toBe(requestId);
});

test('создаёт идентификатор для ранее сохранённой сущности', () => {
  sessionStorage.setItem(
    'sharedEntity',
    JSON.stringify({ type: 'post', id: 15 })
  );

  const { result } = renderHook(() => useShareEntity({}));

  const requestId = result.current.getSharedEntityRequestId();

  expect(requestId).toBeTruthy();
  expect(result.current.getSharedEntityRequestId()).toBe(requestId);
});

test('удаляет идентификатор вместе с сущностью', () => {
  const { result } = renderHook(() => useShareEntity({}));

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
  });

  expect(result.current.getSharedEntityRequestId()).toBeTruthy();

  act(() => {
    result.current.clearSharedEntity();
  });

  expect(result.current.getSharedEntityRequestId()).toBeNull();
});

test('закрепляет получателя при первой попытке пересылки', () => {
  const { result } = renderHook(() => useShareEntity({}));

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
  });

  expect(result.current.getSharedEntityReceiverId()).toBeNull();

  act(() => {
    expect(result.current.bindSharedEntityReceiver(7)).toBe(true);
  });

  expect(result.current.getSharedEntityReceiverId()).toBe(7);

  expect(result.current.bindSharedEntityReceiver(7)).toBe(true);
});

test('не позволяет изменить получателя после первой попытки', () => {
  const { result } = renderHook(() => useShareEntity({}));

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
    result.current.bindSharedEntityReceiver(7);
    result.current.setSharedEntityStatus('failed');
  });

  expect(result.current.bindSharedEntityReceiver(12)).toBe(false);
  expect(result.current.getSharedEntityReceiverId()).toBe(7);
  expect(result.current.getSharedEntityStatus()).toBe('failed');
});

test('не закрепляет получателя без сохранённой сущности', () => {
  const { result } = renderHook(() => useShareEntity({}));

  expect(result.current.bindSharedEntityReceiver(7)).toBe(false);

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
  });

  expect(result.current.bindSharedEntityReceiver(0)).toBe(false);
  expect(result.current.bindSharedEntityReceiver(-1)).toBe(false);
  expect(result.current.bindSharedEntityReceiver(1.5)).toBe(false);
  expect(result.current.getSharedEntityReceiverId()).toBeNull();
});

test('сбрасывает получателя при отмене или выборе новой сущности', () => {
  const { result } = renderHook(() => useShareEntity({}));

  act(() => {
    result.current.shareEntity({ type: 'post', id: 15 });
    result.current.bindSharedEntityReceiver(7);
  });

  act(() => {
    result.current.shareEntity({ type: 'photo', id: 20 });
  });

  expect(result.current.getSharedEntityReceiverId()).toBeNull();

  act(() => {
    result.current.bindSharedEntityReceiver(12);
  });

  expect(result.current.getSharedEntityReceiverId()).toBe(12);

  act(() => {
    result.current.clearSharedEntity();
  });

  expect(result.current.getSharedEntityReceiverId()).toBeNull();
  expect(result.current.getSharedEntity()).toBeNull();
  expect(result.current.getSharedEntityRequestId()).toBeNull();
});
