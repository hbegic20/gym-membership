import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextField } from './text-field';

describe('TextField', () => {
  it('has a visible label tied to the input', () => {
    render(<TextField label="Email" type="email" />);

    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
  });

  it('links the hint and the error to the input and marks it invalid', () => {
    render(<TextField label="Code" hint="6 digits from the email" error="Wrong code" />);
    const input = screen.getByLabelText('Code');

    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('6 digits from the email Wrong code');
  });

  it('is valid and undescribed without hint or error', () => {
    render(<TextField label="Name" />);
    const input = screen.getByLabelText('Name');

    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  it('has a large variant for the reception scan field', () => {
    render(<TextField label="Scan" variant="large" />);

    expect(screen.getByLabelText('Scan')).toHaveAttribute('data-variant', 'large');
    expect(screen.getByLabelText('Scan').className).toContain('min-h-14');
  });
});
