import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AccountMenu } from './account-menu';

function renderMenu() {
  render(
    <div>
      <p>Page</p>
      <AccountMenu name="Demo Owner" menuLabel="Account">
        <button type="button">Sign out</button>
      </AccountMenu>
    </div>,
  );
  return screen.getByText('Demo Owner').closest('details') as HTMLDetailsElement;
}

describe('AccountMenu', () => {
  it('closes on Escape and gives focus back to the trigger', async () => {
    const menu = renderMenu();
    await userEvent.click(screen.getByText('Demo Owner'));
    expect(menu.open).toBe(true);

    await userEvent.keyboard('{Escape}');

    expect(menu.open).toBe(false);
    expect(menu.querySelector('summary')).toHaveFocus();
  });

  it('closes on a click outside but not inside', async () => {
    const menu = renderMenu();
    await userEvent.click(screen.getByText('Demo Owner'));

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(menu.open).toBe(true);

    await userEvent.click(screen.getByText('Page'));
    expect(menu.open).toBe(false);
  });
});
