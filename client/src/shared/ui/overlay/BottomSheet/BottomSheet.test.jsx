import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import { ConfirmDialog } from '../../feedback/ConfirmDialog/ConfirmDialog';
import { BottomSheet } from './BottomSheet';

const TestSheet = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        Открыть комментарии
      </button>

      <BottomSheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Комментарии"
      >
        <button type="button" onClick={() => setConfirmOpen(true)}>
          Открыть подтверждение
        </button>

        <ConfirmDialog
          isOpen={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => setConfirmOpen(false)}
          title="Удалить комментарий?"
        />
      </BottomSheet>
    </>
  );
};

const openSheet = () => {
  const trigger = screen.getByRole('button', {
    name: 'Открыть комментарии',
  });

  trigger.focus();
  fireEvent.click(trigger);

  return trigger;
};

test('Открывает панель, переводит фокус и блокирует прокрутку', () => {
  render(<TestSheet />);

  openSheet();

  const dialog = screen.getByRole('dialog', { name: 'Комментарии' });

  expect(dialog).toHaveFocus();
  expect(document.body.style.overflow).toBe('hidden');
});

test('Закрывается по Escape и возвращает фокус', async () => {
  render(<TestSheet />);

  const trigger = openSheet();

  fireEvent.keyDown(document, { key: 'Escape' });

  await waitFor(() => {
    expect(
      screen.queryByRole('dialog', { name: 'Комментарии' })
    ).not.toBeInTheDocument();
  });

  expect(trigger).toHaveFocus();
});

test('Закрывается по нажатию на затемнённый фон', async () => {
  render(<TestSheet />);

  openSheet();

  const backdrop = screen.getByTestId('bottom-sheet-backdrop');

  fireEvent.click(backdrop);

  await waitFor(() => {
    expect(
      screen.queryByRole('dialog', { name: 'Комментарии' })
    ).not.toBeInTheDocument();
  });
});

test('Удерживает фокус внутри панели при Tab', () => {
  render(<TestSheet />);

  openSheet();

  const closeButton = screen.getByRole('button', {
    name: 'Закрыть панель',
  });

  const lastButton = screen.getByRole('button', {
    name: 'Открыть подтверждение',
  });

  lastButton.focus();
  fireEvent.keyDown(lastButton, { key: 'Tab' });

  expect(closeButton).toHaveFocus();

  closeButton.focus();
  fireEvent.keyDown(closeButton, {
    key: 'Tab',
    shiftKey: true,
  });

  expect(lastButton).toHaveFocus();
});

test('Escape закрывает вложенный диалог, но оставляет панель открытой', async () => {
  render(<TestSheet />);

  openSheet();

  fireEvent.click(
    screen.getByRole('button', { name: 'Открыть подтверждение' })
  );

  expect(
    screen.getByRole('heading', { name: 'Удалить комментарий?' })
  ).toBeInTheDocument();

  fireEvent.keyDown(document, { key: 'Escape' });

  await waitFor(() => {
    expect(
      screen.queryByRole('button', { name: 'Подтвердить' })
    ).not.toBeInTheDocument();
  });

  expect(
    screen.getByRole('dialog', { name: 'Комментарии' })
  ).toBeInTheDocument();

  expect(document.body.style.overflow).toBe('hidden');
});

test('Вложенное окно удерживает фокус и возвращает его в панель', async () => {
  render(<TestSheet />);

  openSheet();

  const trigger = screen.getByRole('button', {
    name: 'Открыть подтверждение',
  });

  trigger.focus();
  fireEvent.click(trigger);

  const dialog = screen.getByRole('dialog', {
    name: 'Удалить комментарий?',
  });

  expect(dialog).toHaveFocus();

  fireEvent.keyDown(dialog, { key: 'Tab' });

  const closeButton = screen.getByRole('button', {
    name: 'Закрыть окно',
  });

  expect(closeButton).toHaveFocus();

  const confirmButton = screen.getByRole('button', {
    name: 'Подтвердить',
  });

  confirmButton.focus();
  fireEvent.keyDown(confirmButton, { key: 'Tab' });

  expect(closeButton).toHaveFocus();

  fireEvent.keyDown(document, { key: 'Escape' });

  await waitFor(() => {
    expect(
      screen.queryByRole('dialog', { name: 'Удалить комментарий?' })
    ).not.toBeInTheDocument();
  });

  expect(trigger).toHaveFocus();
});
