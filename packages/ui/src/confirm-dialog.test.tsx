import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';

function Harness({ withField = false, onConfirm }: { withField?: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title="Reverse payment"
      description="The period is cancelled."
      confirmLabel="Reverse payment"
      cancelLabel="Cancel"
      closeLabel="Close"
      tone="danger"
      onConfirm={onConfirm}
    >
      {withField ? <input aria-label="Reason" /> : null}
    </ConfirmDialog>
  );
}

describe('ConfirmDialog', () => {
  it('starts on Cancel when there is nothing to fill in, so Enter never confirms by accident', () => {
    render(<Harness onConfirm={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('starts in the first field and confirms with Enter', async () => {
    const onConfirm = vi.fn();
    render(<Harness withField onConfirm={onConfirm} />);

    expect(screen.getByLabelText('Reason')).toHaveFocus();
    await userEvent.type(screen.getByLabelText('Reason'), 'Duplicate entry{Enter}');

    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('closes on Cancel without confirming', async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
