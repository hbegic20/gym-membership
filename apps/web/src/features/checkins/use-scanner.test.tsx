import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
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
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [language, setLanguage] = useState('bs');
  return (
    <div>
      <label htmlFor="scan">Scan</label>
      <input id="scan" {...scanner.inputProps} />
      <button type="button" onClick={() => setSubmitted('button')}>
        Let in anyway
      </button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(reason);
        }}
      >
        <label htmlFor="reason">Reason</label>
        <input id="reason" value={reason} onChange={(event) => setReason(event.target.value)} />
        <button type="submit">Confirm</button>
      </form>
      <label htmlFor="language">Language</label>
      <select id="language" value={language} onChange={(event) => setLanguage(event.target.value)}>
        <option value="bs">Bosanski</option>
        <option value="en">English</option>
      </select>
      <p>language: {language}</p>
      <p>{scanner.busy ? 'busy' : 'idle'}</p>
      <p>submitted: {submitted ?? 'nothing'}</p>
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

  it('lets Space press a focused button instead of typing into the field', async () => {
    render(<Harness onScan={vi.fn(async () => undefined)} />);
    screen.getByRole('button', { name: 'Let in anyway' }).focus();

    await userEvent.keyboard(' ');

    expect(screen.getByText('submitted: button')).toBeInTheDocument();
    expect(screen.getByLabelText('Scan')).toHaveValue('');
  });

  it('catches a scan that lands in another field, so its Enter never submits that form', async () => {
    const onScan = vi.fn(async () => undefined);
    render(<Harness onScan={onScan} paused />);
    const reason = screen.getByLabelText('Reason');
    await userEvent.setup({ delay: 60 }).type(reason, 'Left');

    await userEvent.setup({ delay: null }).keyboard('CARD-005{Enter}');

    expect(onScan).toHaveBeenCalledWith('CARD-005');
    expect(reason).toHaveValue('Left');
    expect(screen.getByText('submitted: nothing')).toBeInTheDocument();
  });

  it('lets a person type a reason and press Enter in another field', async () => {
    const onScan = vi.fn(async () => undefined);
    render(<Harness onScan={onScan} paused />);

    await userEvent
      .setup({ delay: 60 })
      .type(screen.getByLabelText('Reason'), 'Card at home{Enter}');

    expect(onScan).not.toHaveBeenCalled();
    expect(screen.getByText('submitted: Card at home')).toBeInTheDocument();
  });

  it('comes back to the field after a click on the page', async () => {
    render(<Harness onScan={vi.fn(async () => undefined)} />);
    const field = screen.getByLabelText('Scan');
    field.blur();
    (document.activeElement as HTMLElement | null)?.blur();

    await userEvent.click(document.body);

    await waitFor(() => expect(field).toHaveFocus());
  });

  it('catches a scan while a dialog button has focus, so its Enter never presses the button', async () => {
    const onScan = vi.fn(async () => undefined);
    render(<Harness onScan={onScan} paused />);
    screen.getByRole('button', { name: 'Confirm' }).focus();

    await userEvent.setup({ delay: null }).keyboard('CARD-006{Enter}');

    expect(onScan).toHaveBeenCalledWith('CARD-006');
    expect(screen.getByText('submitted: nothing')).toBeInTheDocument();
  });

  it('keeps a scan from changing a focused select and loses none of its characters', async () => {
    const onScan = vi.fn(async () => undefined);
    render(<Harness onScan={onScan} />);
    screen.getByLabelText('Language').focus();

    await userEvent.setup({ delay: null }).keyboard('ENG-4455{Enter}');

    expect(onScan).toHaveBeenCalledWith('ENG-4455');
    expect(screen.getByText('language: bs')).toBeInTheDocument();
  });
});
