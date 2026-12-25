import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './button';

describe('Button', () => {
  it('is a plain button, not a form submit, unless asked', () => {
    render(<Button>Record payment</Button>);

    expect(screen.getByRole('button', { name: 'Record payment' })).toHaveAttribute(
      'type',
      'button',
    );
  });

  it('is busy and cannot be clicked twice while loading', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Record payment
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Record payment' });

    await userEvent.click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders its child as the element when asChild is set', () => {
    render(
      <Button asChild variant="secondary">
        <a href="/admin/members">Members</a>
      </Button>,
    );

    expect(screen.getByRole('link', { name: 'Members' })).toHaveClass('border-border-strong');
  });
});
