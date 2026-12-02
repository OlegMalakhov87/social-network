
import { getVideoActions } from './getVideoActions';

test('Публичное видео можно переслать', () => {
  const onShare = jest.fn();

  const actions = getVideoActions({
    video: { id: 12, isPublic: true },
    onShare,
  });

  const shareAction = actions.find(
    (action) => action.key === 'share'
  );

  expect(shareAction).toBeDefined();
  expect(shareAction.ariaLabel).toBe('Поделиться');

  shareAction.onClick();

  expect(onShare).toHaveBeenCalledTimes(1);
});

test('Приватное видео нельзя переслать', () => {
  const actions = getVideoActions({
    video: { id: 12, isPublic: false },
    onShare: jest.fn(),
  });

  expect(
    actions.find((action) => action.key === 'share')
  ).toBeUndefined();
});

test('Видео без подтверждённой публичности нельзя переслать', () => {
  const actions = getVideoActions({
    video: { id: 12 },
    onShare: jest.fn(),
  });

  expect(
    actions.find((action) => action.key === 'share')
  ).toBeUndefined();
});
