import { MEMBER_STATUSES } from '@gym/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge';

describe('StatusBadge', () => {
  it.each(MEMBER_STATUSES)('shows the word for %s, never colour alone', (status) => {
    render(<StatusBadge status={status} label={`label for ${status}`} />);

    const badge = screen.getByText(`label for ${status}`);
    expect(badge).toHaveAttribute('data-status', status);
    expect(badge.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
});
