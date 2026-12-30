import { renderHook } from '@testing-library/react';

import {
  useInfiniteScroll,
  useNormalizedData,
  useOptimisticLike,
  useOptimisticMutation,
} from '../../../shared/hooks';
import { useOnline } from '../../users';
import { useFetchComments } from './useFetchComments';

jest.mock('../../users', () => ({
  useOnline: jest.fn(),
}));

jest.mock('../../../shared/hooks', () => ({
  useInfiniteScroll: jest.fn(),
  useNormalizedData: jest.fn(),
  useOptimisticLike: jest.fn(),
  useOptimisticMutation: jest.fn(),
}));

test('Отображает последние комментарии в хронологическом порядке', () => {
  const items = [
    { id: 3, author: { id: 1 } },
    { id: 2, author: { id: 1 } },
    { id: 1, author: { id: 1 } },
  ];

  useInfiniteScroll.mockReturnValue({
    items,
    setItems: jest.fn(),
    isLoading: false,
    isLoadingMore: false,
    hasMore: false,
    error: null,
    loadMore: jest.fn(),
    refetch: jest.fn(),
  });

  useOnline.mockReturnValue(new Map());
  useOptimisticLike.mockReturnValue(jest.fn());
  useOptimisticMutation.mockReturnValue({
    add: jest.fn(),
    edit: jest.fn(),
    remove: jest.fn(),
  });
  useNormalizedData.mockImplementation(({ items: data }) => data);

  const { result } = renderHook(() =>
    useFetchComments({
      targetType: 'posts',
      targetId: 42,
      currentUserId: 1,
      sortKey: 'dateDesc',
    })
  );

  expect(result.current.comments.map((comment) => comment.id)).toEqual([
    1, 2, 3,
  ]);

  expect(items.map((comment) => comment.id)).toEqual([3, 2, 1]);
});
