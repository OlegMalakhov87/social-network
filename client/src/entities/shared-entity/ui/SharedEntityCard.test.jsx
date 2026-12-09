import { fireEvent, render, screen } from '@testing-library/react';

import { SharedEntityCard } from './SharedEntityCard';

test('Видеопост использует обложку и открывается по нажатию', () => {
  const onPlayMedia = jest.fn();

  const entity = {
    id: 15,
    type: 'post',
    mediaType: 'video',
    mediaUrl: '/uploads/post-video.mp4',
    thumbnailUrl: '/uploads/post-thumbnail.jpg',
    previewUrl: '/uploads/post-preview.mp4',
    text: 'Описание видеопоста',
    author: { name: 'Автор' },
    stats: {},
  };

  render(<SharedEntityCard entity={entity} onPlayMedia={onPlayMedia} />);

  const image = screen.getByAltText('Видео');

  expect(image.getAttribute('src')).toBe(entity.thumbnailUrl);

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Воспроизвести',
    })
  );

  expect(onPlayMedia).toHaveBeenCalledWith(entity);
});

test('Видеоновость показывает название и обложку', () => {
  const entity = {
    id: 20,
    type: 'news',
    mediaType: 'video',
    title: 'Видеоновость',
    mediaUrl: '/uploads/news-video.mp4',
    thumbnailUrl: '/uploads/news-thumbnail.jpg',
    previewUrl: '/uploads/news-preview.mp4',
    stats: {},
  };

  render(<SharedEntityCard entity={entity} onPlayMedia={jest.fn()} />);

  expect(screen.getByText('Видеоновость')).toBeTruthy();

  expect(screen.getByAltText('Видеоновость').getAttribute('src')).toBe(
    entity.thumbnailUrl
  );
});

test('Обычное изображение не отображается как видео', () => {
  const entity = {
    id: 25,
    type: 'photo',
    mediaType: 'image',
    mediaUrl: '/uploads/photo.jpg',
    stats: {},
  };

  render(<SharedEntityCard entity={entity} />);

  expect(screen.getByAltText('Изображение').getAttribute('src')).toBe(
    entity.mediaUrl
  );

  expect(
    screen.queryByRole('button', {
      name: 'Воспроизвести',
    })
  ).toBeNull();
});

test('Аудиотрек показывает обложку и вызывает обработчик воспроизведения', () => {
  const onPlayMedia = jest.fn();

  const entity = {
    id: 12,
    type: 'track',
    mediaType: 'audio',
    title: 'Тестовый трек',
    artist: 'Тестовый исполнитель',
    mediaUrl: '/uploads/track.mp3',
    audioUrl: '/uploads/track.mp3',
    coverUrl: '/uploads/cover.jpg',
    duration: 180,
    stats: {},
  };

  render(<SharedEntityCard entity={entity} onPlayMedia={onPlayMedia} />);

  expect(screen.getByText('Тестовый трек')).toBeTruthy();
  expect(screen.getByText('Тестовый исполнитель')).toBeTruthy();

  const cover = screen.getByAltText('Тестовый трек');

  expect(cover.getAttribute('src')).toBe(entity.coverUrl);

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Воспроизвести',
    })
  );

  expect(onPlayMedia).toHaveBeenCalledTimes(1);
  expect(onPlayMedia).toHaveBeenCalledWith(entity);
});

test('Длинное описание можно развернуть и свернуть', () => {
  const entity = {
    id: 10,
    type: 'news',
    title: 'Тестовая новость',
    text: 'Подробное описание новости. '.repeat(12),
    stats: {},
  };

  render(<SharedEntityCard entity={entity} />);

  const expandButton = screen.getByRole('button', {
    name: 'Читать полностью',
  });

  expect(expandButton.getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(expandButton);

  const collapseButton = screen.getByRole('button', {
    name: 'Свернуть',
  });

  expect(collapseButton.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(collapseButton);

  expect(screen.getByRole('button', { name: 'Читать полностью' })).toBeTruthy();
});

test('Статистика пересланной сущности имеет понятную подпись', () => {
  const entity = {
    id: 42,
    type: 'news',
    title: 'Тестовая новость',
    stats: {
      likesCount: 2,
      commentsCount: 3,
      viewsCount: 15,
    },
  };

  render(<SharedEntityCard entity={entity} />);

  expect(
    screen.getByRole('group', {
      name: 'Статистика оригинала',
    })
  ).toBeInTheDocument();

  expect(screen.getByText('Оригинал')).toBeInTheDocument();
});

test('Открывает оригинальную новость по нажатию', () => {
  const onOpenOriginal = jest.fn();

  const entity = {
    id: 329,
    type: 'news',
    title: 'Тестовая новость',
    stats: {},
  };

  render(<SharedEntityCard entity={entity} onOpenOriginal={onOpenOriginal} />);

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Открыть оригинал',
    })
  );

  expect(onOpenOriginal).toHaveBeenCalledWith('/original/news/329');
});

test('Не предлагает переход для неподдерживаемой сущности', () => {
  render(
    <SharedEntityCard
      entity={{
        id: 42,
        type: 'message',
        stats: {},
      }}
      onOpenOriginal={jest.fn()}
    />
  );

  expect(
    screen.queryByRole('button', {
      name: 'Открыть оригинал',
    })
  ).not.toBeInTheDocument();
});

test.each([
  ['video', '/original/video/42'],
  ['track', '/original/track/42'],
])('Открывает оригинал типа %s', (type, expectedPath) => {
  const onOpenOriginal = jest.fn();

  render(
    <SharedEntityCard
      entity={{
        id: 42,
        type,
        stats: {},
      }}
      onOpenOriginal={onOpenOriginal}
    />
  );

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Открыть оригинал',
    })
  );

  expect(onOpenOriginal).toHaveBeenCalledWith(expectedPath);
});

test.each([
  {
    type: 'photo',
    mediaType: 'image',
    mediaUrl: '/uploads/missing-photo.jpg',
    alt: 'Изображение',
    fallback: '/no-image-1200x720.png',
  },
  {
    type: 'video',
    mediaType: 'video',
    mediaUrl: '/uploads/missing-video.mp4',
    thumbnailUrl: '/uploads/missing-thumbnail.jpg',
    alt: 'Видео',
    fallback: '/no-thumbnail-1200x720.png',
  },
  {
    type: 'track',
    mediaType: 'audio',
    mediaUrl: '/uploads/missing-track.mp3',
    coverUrl: '/uploads/missing-cover.jpg',
    alt: 'Обложка трека',
    fallback: '/no-cover-640x360.png',
  },
])(
  'Показывает заглушку, если изображение типа $type недоступно',
  ({ alt, fallback, ...entity }) => {
    render(<SharedEntityCard entity={{ id: 42, stats: {}, ...entity }} />);

    const image = screen.getByAltText(alt);

    fireEvent.error(image);

    expect(image.getAttribute('src')).toBe(fallback);
  }
);
