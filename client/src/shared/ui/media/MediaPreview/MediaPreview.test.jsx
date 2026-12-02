import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MediaPreview } from './MediaPreview';

test('Клавиатура вызывает воспроизведение один раз на нажатие', () => {
  const item = { id: 12, title: 'Тестовое видео' };
  const onClick = jest.fn();

  render(
    <MediaPreview
      item={item}
      src="/uploads/thumbnail.jpg"
      alt={item.title}
      clickable={true}
      onClick={onClick}
      type="video"
    />
  );

  const button = screen.getByRole('button', {
    name: 'Воспроизвести',
  });

  // В карточке только один интерактивный элемент.
  expect(screen.getAllByRole('button')).toHaveLength(1);

  userEvent.tab();

  expect(button).toHaveFocus();

  userEvent.keyboard('{Enter}');

  expect(onClick).toHaveBeenCalledTimes(1);
  expect(onClick).toHaveBeenLastCalledWith(item);

  userEvent.keyboard(' ');

  expect(onClick).toHaveBeenCalledTimes(2);
  expect(onClick).toHaveBeenLastCalledWith(item);
});

test('Заблокированная кнопка не запускает воспроизведение', () => {
  const onClick = jest.fn();

  render(
    <MediaPreview
      item={{ id: 12 }}
      src="/uploads/thumbnail.jpg"
      clickable={true}
      disabled={true}
      onClick={onClick}
    />
  );

  const button = screen.getByRole('button', {
    name: 'Воспроизвести',
  });

  expect(button).toBeDisabled();

  userEvent.click(button);

  expect(onClick).not.toHaveBeenCalled();
});
