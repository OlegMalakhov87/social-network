import { getTrackActions } from './getTrackActions';

test('Публичный трек можно переслать', () => {
  const onShare = jest.fn();

  const actions = getTrackActions({
    track: { id: 12, isPublic: true },
    onShare,
  });

  const shareAction = actions.find((action) => action.key === 'share');

  expect(shareAction).toBeDefined();
  expect(shareAction.ariaLabel).toBe('Поделиться');

  shareAction.onClick();

  expect(onShare).toHaveBeenCalledTimes(1);
});

test('Для приватного трека действие пересылки отсутствует', () => {
  const actions = getTrackActions({
    track: { id: 12, isPublic: false },
    onShare: jest.fn(),
  });

  expect(actions.find((action) => action.key === 'share')).toBeUndefined();
});
