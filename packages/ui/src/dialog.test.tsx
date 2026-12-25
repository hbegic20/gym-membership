import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogTrigger } from './dialog';

function renderDialog() {
  render(
    <Dialog>
      <DialogTrigger>Add member</DialogTrigger>
      <DialogContent title="New member" description="Name and phone" closeLabel="Close">
        <input aria-label="Name" />
      </DialogContent>
    </Dialog>,
  );
}

describe('Dialog', () => {
  it('opens with its title as the accessible name and its description', async () => {
    renderDialog();

    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));

    const dialog = screen.getByRole('dialog', { name: 'New member' });
    expect(dialog).toHaveAccessibleDescription('Name and phone');
  });

  it('closes with the labelled close button and with Escape', async () => {
    renderDialog();

    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
