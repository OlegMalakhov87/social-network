
import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';

import { useInfiniteScrollTrigger } from './useInfiniteScrollTrigger';

const observe = jest.fn();
const disconnect = jest.fn();

let intersectionCallback;

const TestComponent = ({ onLoadMore, hasMore = true }) => {
  const rootRef = useRef(null);

  const triggerRef = useInfiniteScrollTrigger({
    hasMore,
    isLoadingMore: false,
    onLoadMore,
    rootRef,
    rootMargin: '100px 0px 0px 0px',
  });

  return (
    <div data-testid="scroll-container" ref={rootRef}>
      <div data-testid="load-trigger" ref={triggerRef} />
    </div>
  );
};

beforeEach(() => {
  jest.clearAllMocks();

  global.IntersectionObserver = jest.fn((callback) => {
    intersectionCallback = callback;

    return { observe, disconnect };
  });
});

afterEach(() => {
  delete global.IntersectionObserver;
});

test('Использует DOM-контейнер как корень наблюдения', () => {
  render(<TestComponent onLoadMore={jest.fn()} />);

  const root = screen.getByTestId('scroll-container');
  const trigger = screen.getByTestId('load-trigger');

  expect(global.IntersectionObserver).toHaveBeenCalledWith(
    expect.any(Function),
    expect.objectContaining({
      root,
      rootMargin: '100px 0px 0px 0px',
    })
  );

  expect(observe).toHaveBeenCalledWith(trigger);
});

test('Загружает страницу при появлении наблюдаемого элемента', () => {
  const onLoadMore = jest.fn();

  render(<TestComponent onLoadMore={onLoadMore} />);

  act(() => {
    intersectionCallback([{ isIntersecting: true }]);
  });

  expect(onLoadMore).toHaveBeenCalledTimes(1);
});

test('Не создаёт наблюдатель при отсутствии следующей страницы', () => {
  render(<TestComponent hasMore={false} onLoadMore={jest.fn()} />);

  expect(global.IntersectionObserver).not.toHaveBeenCalled();
});
