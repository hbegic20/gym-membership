import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterChips } from './filter-chips';

const options = [
  { value: 'all', label: 'All' },
  { value: 'unpaid', label: 'Unpaid' },
] as const;

describe('FilterChips', () => {
  it('marks the chosen chip as pressed and reports a new choice', async () => {
    const onChange = vi.fn();
    render(<FilterChips label="Status" options={options} value="all" onChange={onChange} />);

    expect(screen.getByRole('group', { name: 'Status' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Unpaid' })).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(screen.getByRole('button', { name: 'Unpaid' }));

    expect(onChange).toHaveBeenCalledWith('unpaid');
  });
});
