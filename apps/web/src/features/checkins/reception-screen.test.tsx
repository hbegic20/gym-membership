import {
  calendarToday,
  type CheckinListItem,
  type CurrentDevice,
  type EntryResult,
} from '@gym/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import bs from '../../../messages/bs.json';
import en from '../../../messages/en.json';
import { ReceptionScreen } from './reception-screen';

const client = vi.hoisted(() => ({ api: { GET: vi.fn(), POST: vi.fn() } }));
vi.mock('@/lib/api/client', () => client);

const DEVICE: CurrentDevice = {
  device: {
    id: '019b1a2c-3d4e-7f00-8a00-000000000005',
    name: 'Front desk',
    kind: 'reception_pc',
    lastSeenAt: null,
    revokedAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
  },
  gym: { id: '019b1a2c-3d4e-7f00-8a00-00000000000a', name: 'Demo Gym', slug: 'demo-gym' },
};

const MEMBER = {
  id: '019b1a2c-3d4e-7f00-8a00-000000000001',
  memberNumber: 42,
  name: 'Alex Morgan',
  photoUrl: null,
  status: 'active' as const,
};

const CHECKIN = {
  id: '019b1a2c-3d4e-7f00-8a00-000000000006',
  memberId: MEMBER.id,
  deviceId: DEVICE.device.id,
  staffId: null,
  method: 'card' as const,
  result: 'ok' as const,
  reason: 'active' as const,
  visitsLeftAfter: 9,
  overrideOf: null,
  offline: false,
  at: '2026-12-27T09:00:00.000Z',
};

const admitted: EntryResult = {
  decision: { result: 'ok', reason: 'active', daysLeft: 30, endsOn: '2027-01-26' },
  checkin: CHECKIN,
  repeatOf: null,
  member: MEMBER,
  membership: { planName: 'Ten visits', planType: 'visits', endsOn: '2027-01-26', visitsLeft: 9 },
};

const frozen: EntryResult = {
  decision: { result: 'denied', reason: 'membership_frozen', frozenUntil: '2027-01-05' },
  checkin: { ...CHECKIN, result: 'denied', reason: 'membership_frozen', visitsLeftAfter: null },
  repeatOf: null,
  member: { ...MEMBER, status: 'frozen' },
  membership: { planName: 'Ten visits', planType: 'visits', endsOn: '2027-01-26', visitsLeft: 10 },
};

const overridden: EntryResult = {
  ...admitted,
  decision: { result: 'ok', reason: 'staff_override' },
  checkin: { ...CHECKIN, id: '019b1a2c-3d4e-7f00-8a00-000000000007', reason: 'staff_override' },
};

function answer<T>(data: T | undefined, status = 200, error?: object) {
  return { data, error, response: new Response(null, { status }) };
}

function renderScreen(locale: 'en' | 'bs' = 'en', mayPair = false) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider
        locale={locale}
        messages={locale === 'en' ? en : bs}
        timeZone="Europe/Sarajevo"
      >
        <ReceptionScreen mayPair={mayPair} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

async function scan(code: string) {
  const field = await screen.findByRole('textbox');
  await userEvent.type(field, `${code}{Enter}`);
}

function scansSent() {
  return client.api.POST.mock.calls.filter(([path]) => path === '/api/v1/checkins/scan');
}

function serverAnswers(recent: CheckinListItem[] = []) {
  client.api.GET.mockImplementation(async (path: string) =>
    path === '/api/v1/checkins' ? answer({ items: recent, nextCursor: null }) : answer(DEVICE),
  );
}

function recentCalls() {
  return client.api.GET.mock.calls.filter(([path]) => path === '/api/v1/checkins');
}

beforeEach(() => {
  vi.clearAllMocks();
  serverAnswers();
});

describe('setting up the PC', () => {
  it('lets the owner set up an unpaired PC, then shows the scan field', async () => {
    client.api.GET.mockResolvedValueOnce(answer(undefined, 401, { code: 'DEVICE_NOT_PAIRED' }));
    client.api.POST.mockResolvedValue(answer(DEVICE.device, 201));
    renderScreen('en', true);

    const name = await screen.findByLabelText('Name of this PC');
    expect(name).toHaveValue('Front desk');
    await userEvent.click(screen.getByRole('button', { name: 'Set up this PC' }));

    expect(client.api.POST).toHaveBeenCalledWith('/api/v1/devices', {
      body: { name: 'Front desk', kind: 'reception_pc' },
    });
    expect(await screen.findByLabelText('Scan a card or QR code')).toHaveFocus();
  });

  it('tells reception to ask the owner, in Bosnian', async () => {
    client.api.GET.mockResolvedValue(answer(undefined, 401, { code: 'DEVICE_NOT_PAIRED' }));
    renderScreen('bs');

    expect(await screen.findByText(/Vlasnik se jednom prijavi ovdje/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('scanning', () => {
  it('shows who came in, their status, the paid-until date and visits left', async () => {
    client.api.POST.mockResolvedValue(answer(admitted));
    renderScreen('en');

    await scan('CARD-001');

    const card = await screen.findByRole('region', { name: 'Entry allowed' });
    expect(within(card).getByText('Alex Morgan')).toBeInTheDocument();
    expect(within(card).getByText('MBR-0042')).toBeInTheDocument();
    expect(within(card).getByText('Active')).toBeInTheDocument();
    expect(within(card).getByText('Paid until 26 Jan 2027')).toBeInTheDocument();
    expect(within(card).getByText('Visits left: 9')).toBeInTheDocument();
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
    expect(scansSent()[0]?.[1]).toMatchObject({ body: { code: 'CARD-001' } });
  });

  it('lets a frozen member in anyway with a reason, in Bosnian', async () => {
    client.api.POST.mockImplementation(async (path: string) =>
      path === '/api/v1/checkins/scan' ? answer(frozen) : answer(overridden),
    );
    renderScreen('bs');

    await scan('CARD-001');
    const card = await screen.findByRole('region', { name: 'Ulaz odbijen' });
    expect(within(card).getByText('Zamrznuto do 5. 1. 2027.')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Ipak propusti' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ipak propustiti: Alex Morgan?' });
    await userEvent.type(within(dialog).getByLabelText('Razlog'), 'Kartica ostala kod kuće');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Propusti' }));

    expect(await screen.findByRole('region', { name: 'Ulaz dozvoljen' })).toHaveTextContent(
      'Propušteno od strane osoblja',
    );
    expect(client.api.POST).toHaveBeenCalledWith('/api/v1/checkins/{id}/override', {
      params: { path: { id: frozen.checkin?.id } },
      body: { reason: 'Kartica ostala kod kuće', idempotencyKey: expect.any(String) },
    });
    expect(screen.getByRole('textbox', { name: 'Skeniranje kartice ili QR koda' })).toHaveFocus();
  });

  it('asks for a reason of at least 3 characters before letting anyone in', async () => {
    client.api.POST.mockResolvedValue(answer(frozen));
    renderScreen('en');

    await scan('CARD-001');
    await userEvent.click(await screen.findByRole('button', { name: 'Let in anyway' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'ok');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Let in' }));

    expect(
      await within(dialog).findByText('Write a reason of at least 3 characters.'),
    ).toBeInTheDocument();
    expect(client.api.POST).toHaveBeenCalledTimes(1);
  });

  it('says when a card is unknown, without a way to let anyone in', async () => {
    client.api.POST.mockResolvedValue(
      answer<EntryResult>({
        decision: { result: 'denied', reason: null },
        checkin: null,
        repeatOf: null,
        member: null,
        membership: null,
      }),
    );
    renderScreen('en');

    await scan('CARD-404');

    const card = await screen.findByRole('region', { name: 'Unknown card or code' });
    expect(within(card).getByText('Code: CARD-404')).toBeInTheDocument();
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows when someone was already checked in', async () => {
    client.api.POST.mockResolvedValue(
      answer<EntryResult>({
        ...admitted,
        decision: { result: 'repeat', reason: null },
        checkin: null,
        repeatOf: CHECKIN,
      }),
    );
    renderScreen('en');

    await scan('CARD-001');

    expect(await screen.findByRole('region', { name: 'Already checked in' })).toHaveTextContent(
      'Entry recorded at 10:00',
    );
  });

  it('says there is no connection when the request fails, and keeps scanning', async () => {
    client.api.POST.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    client.api.POST.mockResolvedValueOnce(answer(admitted));
    renderScreen('en');

    await scan('CARD-001');
    expect(await screen.findByText('No connection to the server. Scan again.')).toBeInTheDocument();
    await scan('CARD-001');

    expect(await screen.findByRole('region', { name: 'Entry allowed' })).toBeInTheDocument();
    expect(scansSent()[0]?.[1]?.body.idempotencyKey).not.toBe(
      scansSent()[1]?.[1]?.body.idempotencyKey,
    );
  });

  it('translates an API error such as too many unknown codes', async () => {
    client.api.POST.mockResolvedValue(answer(undefined, 429, { code: 'RATE_LIMITED' }));
    renderScreen('en');

    await scan('CARD-404');

    expect(await screen.findByText(en.errors.RATE_LIMITED)).toBeInTheDocument();
  });

  it('goes back to the set-up screen when the PC was revoked', async () => {
    client.api.POST.mockResolvedValue(answer(undefined, 401, { code: 'DEVICE_NOT_PAIRED' }));
    renderScreen('en');
    await screen.findByRole('textbox');
    client.api.GET.mockResolvedValue(answer(undefined, 401, { code: 'DEVICE_NOT_PAIRED' }));

    await scan('CARD-001');

    expect(await screen.findByText(/This PC isn't set up for scanning yet/)).toBeInTheDocument();
  });

  it('closes the let-in dialog and handles a scan that arrives while it is open', async () => {
    client.api.POST.mockResolvedValueOnce(answer(frozen)).mockResolvedValueOnce(answer(admitted));
    renderScreen('en');
    await scan('CARD-001');
    await userEvent.click(await screen.findByRole('button', { name: 'Let in anyway' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.setup({ delay: 60 }).type(within(dialog).getByLabelText('Reason'), 'Late');

    await userEvent.setup({ delay: null }).keyboard('CARD-002{Enter}');

    expect(await screen.findByRole('region', { name: 'Entry allowed' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(scansSent()[1]?.[1]).toMatchObject({ body: { code: 'CARD-002' } });
    expect(client.api.POST).not.toHaveBeenCalledWith(
      '/api/v1/checkins/{id}/override',
      expect.anything(),
    );
  });

  it('replaces the last result with Checking while the next scan is on its way', async () => {
    let finish: (value: ReturnType<typeof answer<EntryResult>>) => void = () => undefined;
    client.api.POST.mockResolvedValueOnce(answer(admitted)).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderScreen('en');
    await scan('CARD-001');
    await screen.findByRole('region', { name: 'Entry allowed' });

    await scan('CARD-002');

    expect(screen.queryByRole('region', { name: 'Entry allowed' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Checking…').length).toBeGreaterThan(0);
    finish(answer(frozen));
    expect(await screen.findByRole('region', { name: 'Entry denied' })).toBeInTheDocument();
  });
});

describe('when the device check fails', () => {
  it('offers to try again instead of setting the PC up again', async () => {
    client.api.GET.mockResolvedValueOnce(answer(undefined, 503, { code: 'SERVICE_UNAVAILABLE' }));
    renderScreen('en', true);

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(screen.queryByLabelText('Name of this PC')).not.toBeInTheDocument();
    expect(await screen.findByLabelText('Scan a card or QR code')).toBeInTheDocument();
  });
});

describe('recent scans', () => {
  const fromOtherDesk: CheckinListItem = {
    ...CHECKIN,
    id: '019b1a2c-3d4e-7f00-8a00-000000000009',
    result: 'denied',
    reason: 'member_pending',
    visitsLeftAfter: null,
    at: '2026-12-27T08:15:00.000Z',
    member: { name: 'Sam Smith', memberNumber: 7 },
  };

  it('shows today’s check-ins from the server, also those from another desk', async () => {
    serverAnswers([
      { ...CHECKIN, member: { name: 'Alex Morgan', memberNumber: 42 } },
      fromOtherDesk,
    ]);
    renderScreen('en');

    const list = await screen.findByRole('list');

    expect(list).toHaveTextContent('Alex Morgan10:00Entry allowed');
    expect(list).toHaveTextContent('Sam Smith09:15Not activated yet');
    expect(recentCalls()[0]?.[1]).toMatchObject({
      params: { query: { date: calendarToday(), limit: 5 } },
    });
  });

  it('asks the server again after a scan', async () => {
    client.api.POST.mockResolvedValue(answer(admitted));
    renderScreen('en');
    await screen.findByRole('textbox');
    const before = recentCalls().length;

    await scan('CARD-001');
    await screen.findByRole('region', { name: 'Entry allowed' });

    await waitFor(() => expect(recentCalls().length).toBeGreaterThan(before));
  });
});
