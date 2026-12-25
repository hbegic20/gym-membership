import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from './badge';

describe('Badge', () => {
  it('shows its word in the tone it was given', () => {
    render(<Badge tone="danger">Reversal</Badge>);

    expect(screen.getByText('Reversal')).toHaveClass('bg-danger-bg', 'text-danger');
  });
});
