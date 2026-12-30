import { render } from '@testing-library/react';

import { useLockBodyScroll } from './useLockBodyScroll';

const LockScroll = () => {
  useLockBodyScroll();

  return null;
};

test('Блокирует прокрутку до закрытия последнего окна', () => {
  const originalOverflow = document.body.style.overflow;
  document.body.style.overflow = 'auto';

  const { rerender, unmount } = render(
    <>
      <LockScroll key="sheet" />
      <LockScroll key="modal" />
    </>
  );

  try {
    expect(document.body.style.overflow).toBe('hidden');

    rerender(
      <>
        <LockScroll key="modal" />
      </>
    );

    expect(document.body.style.overflow).toBe('hidden');

    unmount();

    expect(document.body.style.overflow).toBe('auto');
  } finally {
    unmount();
    document.body.style.overflow = originalOverflow;
  }
});
