import { fireEvent, render, screen } from '@testing-library/react';

import { ActionsBar } from './ActionsBar';

test('Действие без текста имеет доступное имя', () => {
  const onClick = jest.fn();

  render(
    <ActionsBar
      actions={[
        {
          key: 'share',
          icon: '↗️',
          label: '',
          ariaLabel: 'Поделиться',
          onClick,
        },
      ]}
    />
  );

  const button = screen.getByRole('button', {
    name: 'Поделиться',
  });

  fireEvent.click(button);

  expect(onClick).toHaveBeenCalledTimes(1);
});
