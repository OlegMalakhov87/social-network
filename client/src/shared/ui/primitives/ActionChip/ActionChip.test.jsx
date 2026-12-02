import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ActionChip } from './ActionChip';

test.each(['{Enter}', ' '])(
  'Кнопка выполняет действие один раз при нажатии %s',
  (key) => {
    const onClick = jest.fn();

    render(<ActionChip icon="↗️" ariaLabel="Поделиться" onClick={onClick} />);

    const button = screen.getByRole('button', {
      name: 'Поделиться',
    });

    button.focus();
    expect(button).toHaveFocus();

    userEvent.keyboard(key);

    expect(onClick).toHaveBeenCalledTimes(1);
  }
);
