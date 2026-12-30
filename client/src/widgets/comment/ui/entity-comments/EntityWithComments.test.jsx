import { render, screen } from '@testing-library/react';

import { CommentsSection } from '../comments-section/CommentsSection';
import { EntityWithComments } from './EntityWithComments';

jest.mock('../comments-section/CommentsSection', () => ({
  CommentsSection: jest.fn(() => null),
}));

test('Сохраняет панель в дереве при открытии и закрытии', () => {
  const props = {
    entity: { id: 42 },
    targetType: 'posts',
    onClose: jest.fn(),
    currentUser: { id: 7 },
    onCommentChange: jest.fn(),
    renderEntity: (entity) => <div>Публикация {entity.id}</div>,
  };

  const { rerender } = render(<EntityWithComments {...props} isOpen={false} />);

  expect(screen.getByText('Публикация 42')).toBeInTheDocument();
  expect(CommentsSection).toHaveBeenCalled();

  const getPanelProps = () =>
    CommentsSection.mock.calls[CommentsSection.mock.calls.length - 1][0];

  expect(getPanelProps()).toEqual(
    expect.objectContaining({
      isOpen: false,
      targetType: 'posts',
      targetId: 42,
    })
  );

  rerender(<EntityWithComments {...props} isOpen={true} />);

  expect(getPanelProps().isOpen).toBe(true);

  rerender(<EntityWithComments {...props} isOpen={false} />);

  expect(getPanelProps().isOpen).toBe(false);
});
