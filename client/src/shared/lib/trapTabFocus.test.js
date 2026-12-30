import { trapTabFocus } from './trapTabFocus';

describe('trapTabFocus', () => {
  let container;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  test.each(['video', 'audio'])(
    'Не блокирует переход Tab к элементу %s с controls',
    (tag) => {
      container.innerHTML = `
        <button type="button">Закрыть</button>
        <${tag} controls></${tag}>
      `;

      const closeButton = container.querySelector('button');
      closeButton.focus();

      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        cancelable: true,
      });

      trapTabFocus(event, container);

      expect(event.defaultPrevented).toBe(false);
    }
  );

  test('Удерживает фокус, если других элементов управления нет', () => {
    container.innerHTML = `
      <button type="button">Закрыть</button>
      <video></video>
    `;

    const closeButton = container.querySelector('button');
    closeButton.focus();

    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      cancelable: true,
    });

    trapTabFocus(event, container);

    expect(event.defaultPrevented).toBe(true);
    expect(closeButton).toHaveFocus();
  });
});
