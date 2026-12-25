import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { LanguageSwitch } from './language-switch';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const actions = vi.hoisted(() => ({ saveLocale: vi.fn() }));
const client = vi.hoisted(() => ({ api: { PATCH: vi.fn() } }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/features/auth/actions', () => actions);
vi.mock('@/lib/api/client', () => client);

function renderSwitch() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LanguageSwitch />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('LanguageSwitch', () => {
  it('saves the language on the account before switching the page', async () => {
    client.api.PATCH.mockResolvedValue({
      data: {
        user: { id: '1', name: 'Demo', email: 'demo@example.com', role: 'owner', locale: 'bs' },
        gym: { id: '2', name: 'Demo Gym', slug: 'demo-gym' },
      },
      error: undefined,
      response: new Response(null, { status: 200 }),
    });
    renderSwitch();

    await userEvent.selectOptions(screen.getByLabelText('Language'), 'bs');

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(client.api.PATCH).toHaveBeenCalledWith('/api/v1/me', { body: { locale: 'bs' } });
    expect(actions.saveLocale).toHaveBeenCalledWith('bs');
  });

  it('keeps the language and explains when saving fails', async () => {
    client.api.PATCH.mockResolvedValue({
      data: undefined,
      error: { code: 'RATE_LIMITED', message: 'Too many requests.' },
      response: new Response(null, { status: 429 }),
    });
    renderSwitch();

    await userEvent.selectOptions(screen.getByLabelText('Language'), 'bs');

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests.');
    expect(actions.saveLocale).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
