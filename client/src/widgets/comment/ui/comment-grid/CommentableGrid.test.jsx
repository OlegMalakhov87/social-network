import { fireEvent, render, screen } from '@testing-library/react';

import { CommentsSection } from '../comments-section/CommentsSection';
import { CommentableGrid } from './CommentableGrid';

jest.mock('../comments-section/CommentsSection', () => ({
  CommentsSection: jest.fn(() => null),
}));

test('Передаёт выбранную сущность в панель и сохраняет её при закрытии', () => {
  const onToggleComments = jest.fn();

  const props = {
    items: [{ id: 1 }, { id: 2 }],
    onToggleComments,
    onCloseComments: jest.fn(),
    currentUser: { id: 7 },
    onCommentChange: jest.fn(),
    renderItem: ({ item, onToggleComments: onToggle }) => (
      <button type="button" onClick={() => onToggle(item.id)}>
        Комментарии {item.id}
      </button>
    ),
  };

  const { rerender } = render(
    <CommentableGrid {...props} commentTarget={null} />
  );

  const getPanelProps = () =>
    CommentsSection.mock.calls[CommentsSection.mock.calls.length - 1][0];

  expect(getPanelProps().isOpen).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Комментарии 2' }));

  expect(onToggleComments).toHaveBeenCalledWith(2);

  rerender(
    <CommentableGrid {...props} commentTarget={{ type: 'photos', id: 2 }} />
  );

  expect(getPanelProps()).toEqual(
    expect.objectContaining({
      isOpen: true,
      targetType: 'photos',
      targetId: 2,
    })
  );

  rerender(<CommentableGrid {...props} commentTarget={null} />);

  expect(getPanelProps().isOpen).toBe(false);
});
