import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useScanner } from './use-scanner';

function Harness({
  onScan,
  paused = false,
}: {
  onScan: (code: string) => Promise<void>;
  paused?: boolean;
}) {
  const scanner = useScanner({ onScan, paused });
  return (
    <div>
      <label htmlFor="scan">Scan</label>
      <input id="scan" {...scanner.inputProps} />
      <button type="button">Let in anyway</button>
      <p>{scanner.busy ? 'busy' : 'idle'}</p>
    </div>
  );
}

describe('useScanner', () => {
  it('focuses the field and sends what was typed when Enter comes, trimmed', async () => {
    const onScan = vi.fn(async () => undefined);
    render(<Harness onScan={onScan} />);
    const field = screen.getByLabelText('Scan');

    expect(field).toHaveFocus();
    await userEvent.keyboard('  CARD-001 {Enter}');

    expect(onScan).toHaveBeenCalledWith('CARD-001');
    expect(field).toHaveValue('');
  });

  it('ignores an empty Enter', async () => {
    const onScan = vi.fn(async () => undefined);
    render(<Harness onScan={onScan} />);

    await userEvent.keyboard('{Enter}   {Enter}');

    expect(onScan).not.toHaveBeenCalled();
  });

  it('sends scans one after the other while an earlier one is still being checked', async () => {
    const order: string[] = [];
    let finishFirst: () => void = () => undefined;
    const onScan = vi.fn(async (code: string) => {
      order.push(`start ${code}`);
      if (code === 'CARD-001') {
        await new Promise<void>((resolve) => {
          finishFirst = resolve;
        });
      }
      order.push(`end ${code}`);
    });
    render(<Harness onScan={onScan} />);

    await userEvent.keyboard('CARD-001{Enter}CARD-002{Enter}');
    expect(screen.getByText('busy')).toBeInTheDocument();
    expect(order).toEqual(['start CARD-001']);
    finishFirst();

    await waitFor(() => expect(screen.getByText('idle')).toBeInTheDocument());
    expect(order).toEqual(['start CARD-001', 'end CARD-001', 'start CARD-002', 'end CARD-002']);
  });

  it('keeps going after a scan fails', async () => {
    const onScan = vi
      .fn(async (_code: string) => undefined)
      .mockRejectedValueOnce(new Error('network'));
    render(<Harness onScan={onScan} />);

    await userEvent.keyboard('CARD-001{Enter}CARD-002{Enter}');

    await waitFor(() => expect(onScan).toHaveBeenCalledTimes(2));
    expect(onScan).toHaveBeenLastCalledWith('CARD-002');
  });

  it('pulls a scan that starts while a button has focus back into the field', async () => {
    const onScan = vi.fn(async () => undefined);
    render(<Harness onScan={onScan} />);
    screen.getByRole('button', { name: 'Let in anyway' }).focus();

    await userEvent.keyboard('CARD-003{Enter}');

    expect(screen.getByLabelText('Scan')).toHaveFocus();
    expect(onScan).toHaveBeenCalledWith('CARD-003');
  });

  it('lets keyboard users tab to a button without pulling focus back', async () => {
    render(<Harness onScan={vi.fn(async () => undefined)} />);

    await userEvent.tab();

    expect(screen.getByRole('button', { name: 'Let in anyway' })).toHaveFocus();
  });

  it('comes back to the field when focus falls to the page', async () => {
    render(<Harness onScan={vi.fn(async () => undefined)} />);
    const field = screen.getByLabelText('Scan');

    field.blur();

    await waitFor(() => expect(field).toHaveFocus());
  });

  it('leaves the keyboard alone while paused, for example when a dialog is open', async () => {
    const onScan = vi.fn(async () => undefined);
    render(<Harness onScan={onScan} paused />);
    const button = screen.getByRole('button', { name: 'Let in anyway' });
    button.focus();

    await userEvent.keyboard('CARD-004');

    expect(button).toHaveFocus();
    expect(screen.getByLabelText('Scan')).toHaveValue('');
  });
});
