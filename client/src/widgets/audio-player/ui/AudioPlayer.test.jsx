import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AudioPlayer } from './AudioPlayer';

test('Аудиоплеер закрывается с клавиатуры', () => {
  const onClose = jest.fn();

  render(
    <AudioPlayer
      currentTrack={{
        id: 1,
        title: 'Тестовый трек',
        artist: 'Исполнитель',
        audioUrl: '/uploads/track.mp3',
      }}
      volume={0.5}
      progress={0}
      currentTime={0}
      duration={180}
      repeat="off"
      shuffle={false}
      formatTime={() => '00:00'}
      onClose={onClose}
    />
  );

  const closeButton = screen.getByRole('button', {
    name: 'Закрыть плеер',
  });

  closeButton.focus();

  expect(closeButton).toHaveFocus();

  userEvent.keyboard('{Enter}');

  expect(onClose).toHaveBeenCalledTimes(1);

  userEvent.keyboard(' ');

  expect(onClose).toHaveBeenCalledTimes(2);
});
