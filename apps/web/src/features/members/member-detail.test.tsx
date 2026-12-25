import {
  formatMoney,
  type Member,
  type Membership,
  type Payment,
  type PaymentListItem,
  type Plan,
  type RecordedPayment,
} from '@gym/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import bs from '../../../messages/bs.json';
import en from '../../../messages/en.json';
import { reversiblePaymentId } from '../payments/payment-history';
import { MemberDetail } from './member-detail';

const client = vi.hoisted(() => ({ api: { GET: vi.fn(), POST: vi.fn() } }));
vi.mock('@/lib/api/client', () => client);

const MEMBER_ID = '019b1a2c-3d4e-7f00-8a00-000000000001';
const ACTIVATE_50_EN = `Activate and charge ${formatMoney(5000, 'en', { whole: true })}`;
const ACTIVATE_50_BS = `Aktiviraj i naplati ${formatMoney(5000, 'bs', { whole: true })}`;
const pending: Member = {
  id: MEMBER_ID,
  memberNumber: 42,
  name: 'Alex Adams',
  phone: null,
  photoUrl: null,
  status: 'pending',
  paidUntil: null,
  hasLogin: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const monthly: Plan = {
  id: '019b1a2c-3d4e-7f00-8a00-0000000000a1',
  name: 'Monthly',
  priceFeninga: 5000,
  type: 'days',
  length: 30,
  validDays: null,
  archivedAt: null,
};

const visits: Plan = {
  id: '019b1a2c-3d4e-7f00-8a00-0000000000a2',
  name: '12 visits',
  priceFeninga: 4000,
  type: 'visits',
  length: 12,
  validDays: 60,
  archivedAt: null,
};

function paymentOf(overrides: Partial<Payment>): Payment {
  return {
    id: '019b1a2c-3d4e-7f00-8a00-0000000000p1',
    memberId: MEMBER_ID,
    membershipId: '019b1a2c-3d4e-7f00-8a00-0000000000m1',
    amountFeninga: 5000,
    method: 'cash',
    takenBy: '019b1a2c-3d4e-7f00-8a00-0000000000s1',
    shiftId: null,
    stornoOf: null,
    stornoReason: null,
    createdAt: '2026-12-24T09:15:00.000Z',
    ...overrides,
  };
}

function listItemOf({
  planName = 'Monthly',
  ...overrides
}: Partial<PaymentListItem>): PaymentListItem {
  return { ...paymentOf(overrides), planName };
}

const membership: Membership = {
  id: '019b1a2c-3d4e-7f00-8a00-0000000000m1',
  memberId: MEMBER_ID,
  planId: monthly.id,
  startsOn: '2026-12-24',
  endsOn: '2027-01-22',
  visitsLeft: null,
  frozenUntil: null,
  cancelledAt: null,
};

const ok = (data: unknown, status = 200) => ({
  data,
  error: undefined,
  response: new Response(null, { status }),
});

const failure = (code: string, status: number) => ({
  data: undefined,
  error: { code, message: code },
  response: new Response(null, { status }),
});

let payments: PaymentListItem[] = [];

function mockGets() {
  client.api.GET.mockImplementation(async (path: string) => {
    if (path === '/api/v1/plans') {
      return ok({ items: [monthly, visits] });
    }
    if (path === '/api/v1/payments') {
      return ok({ items: payments, nextCursor: null });
    }
    return ok(pending);
  });
}

function renderDetail(locale: 'en' | 'bs' = 'en', member: Member = pending) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bs}>
        <MemberDetail initialMember={member} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

function recordedBodies() {
  return client.api.POST.mock.calls
    .filter(([path]) => path === '/api/v1/payments')
    .map(([, options]) => (options as { body: Record<string, unknown> }).body);
}

beforeEach(() => {
  vi.clearAllMocks();
  payments = [];
  mockGets();
});

describe('member header and history', () => {
  it('shows number, status, never-paid and an empty history', async () => {
    renderDetail('en');

    expect(screen.getByRole('heading', { name: 'Alex Adams' })).toBeInTheDocument();
    expect(screen.getByText('MBR-0042')).toBeInTheDocument();
    expect(screen.getByText('Pending activation')).toBeInTheDocument();
    expect(screen.getByText('Never paid')).toBeInTheDocument();
    expect(await screen.findByText('No payments yet')).toBeInTheDocument();
  });

  it('lists a payment and its reversal in Bosnian, and offers no further reversal', async () => {
    payments = [
      listItemOf({
        id: 'storno',
        amountFeninga: -5000,
        stornoOf: 'original',
        stornoReason: 'Duplicate entry',
        createdAt: '2026-12-24T09:30:00.000Z',
      }),
      listItemOf({ id: 'original' }),
    ];
    renderDetail('bs');

    expect(await screen.findByText('-50,00 KM')).toBeInTheDocument();
    expect(screen.getByText('50,00 KM')).toBeInTheDocument();
    expect(screen.getByText('Storno')).toBeInTheDocument();
    expect(screen.getByText('Stornirano')).toBeInTheDocument();
    expect(screen.getByText('Razlog: Duplicate entry')).toBeInTheDocument();
    expect(screen.getAllByText('Monthly · 24. 12. 2026. · 10:15 · Gotovina')).toHaveLength(1);
    expect(screen.getAllByText(/^Monthly · 24\. 12\. 2026\. · 10:\d\d · Gotovina$/)).toHaveLength(
      2,
    );
    expect(screen.queryByRole('button', { name: 'Storniraj' })).not.toBeInTheDocument();
  });

  it('shows the plan name as typed and leaves it out when there is none', async () => {
    payments = [
      listItemOf({ id: 'newest', planName: 'Morning & weekend', method: 'card' }),
      listItemOf({ id: 'older', planName: null, createdAt: '2026-12-23T17:05:00.000Z' }),
    ];
    renderDetail('en');

    expect(
      await screen.findByText('Morning & weekend · 24 Dec 2026 · 10:15 · Card'),
    ).toBeInTheDocument();
    expect(screen.getByText('23 Dec 2026 · 18:05 · Cash')).toBeInTheDocument();
  });

  it('offers a reversal only on the newest payment that is not reversed', () => {
    const newest = listItemOf({ id: 'newest', createdAt: '2026-12-24T10:00:00.000Z' });
    const reversedOne = listItemOf({ id: 'reversed' });
    const storno = listItemOf({ id: 'storno', stornoOf: 'reversed', amountFeninga: -5000 });
    const older = listItemOf({ id: 'older' });

    expect(reversiblePaymentId([newest, storno, reversedOne, older])).toBe('newest');
    expect(reversiblePaymentId([storno, reversedOne, older])).toBe('older');
    expect(reversiblePaymentId([])).toBeNull();
  });
});

describe('recording a payment', () => {
  async function openDialog(locale: 'en' | 'bs' = 'en') {
    renderDetail(locale);
    await userEvent.click(
      screen.getByRole('button', {
        name: locale === 'en' ? 'Activate and record payment' : 'Aktiviraj i naplati',
      }),
    );
    return screen.getByRole('dialog');
  }

  async function chooseMonthly(dialog: HTMLElement) {
    await userEvent.click(await within(dialog).findByRole('radio', { name: /Monthly/ }));
  }

  it('shows each plan with its price and length in the user’s language', async () => {
    const dialog = await openDialog('bs');

    expect(await within(dialog).findByText('30 dana')).toBeInTheDocument();
    expect(within(dialog).getByText('12 dolazaka u 60 dana')).toBeInTheDocument();
    expect(within(dialog).getByText('40 KM')).toBeInTheDocument();
    await chooseMonthly(dialog);
    expect(within(dialog).getByRole('button', { name: ACTIVATE_50_BS })).toBeInTheDocument();
  });

  it('chooses no plan for the desk and starts on the first one', async () => {
    const dialog = await openDialog();

    const radios = await within(dialog).findAllByRole('radio', { name: /visits|Monthly/ });
    expect(radios.every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    expect(
      within(dialog).getByRole('button', { name: 'Activate and record payment' }),
    ).toBeDisabled();
    await waitFor(() => expect(radios[0]).toHaveFocus());
  });

  it('sends the plan price and method, then shows the new status and paid-until date', async () => {
    client.api.POST.mockResolvedValue(
      ok(
        {
          payment: paymentOf({ method: 'card' }),
          membership,
          member: { ...pending, status: 'active', paidUntil: '2027-01-22' },
        } satisfies RecordedPayment,
        201,
      ),
    );
    const dialog = await openDialog();

    await chooseMonthly(dialog);
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Card' }));
    await userEvent.click(within(dialog).getByRole('button', { name: ACTIVATE_50_EN }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(recordedBodies()).toEqual([
      {
        memberId: MEMBER_ID,
        planId: monthly.id,
        amountFeninga: 5000,
        method: 'card',
        idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      },
    ]);
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('22 Jan 2027')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Payment recorded. Paid until 22 Jan 2027.',
    );
  });

  it('retries with the same key after a failure, and a new opening gets a new key', async () => {
    client.api.POST.mockResolvedValue(failure('SERVICE_UNAVAILABLE', 503));
    const dialog = await openDialog();
    await chooseMonthly(dialog);
    const submit = within(dialog).getByRole('button', { name: ACTIVATE_50_EN });

    await userEvent.click(submit);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The service is busy');
    await userEvent.click(submit);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Activate and record payment' }));
    const reopened = screen.getByRole('dialog');
    await chooseMonthly(reopened);
    await userEvent.click(within(reopened).getByRole('button', { name: ACTIVATE_50_EN }));

    await waitFor(() => expect(recordedBodies()).toHaveLength(3));
    const [first, retry, again] = recordedBodies().map((body) => body.idempotencyKey);
    expect(retry).toBe(first);
    expect(again).not.toBe(first);
  });

  it('reloads the plans when the price changed and explains why', async () => {
    client.api.POST.mockResolvedValue(failure('PAYMENT_AMOUNT_MISMATCH', 409));
    const dialog = await openDialog();
    const plansLoads = () =>
      client.api.GET.mock.calls.filter(([path]) => path === '/api/v1/plans').length;
    await chooseMonthly(dialog);
    const before = plansLoads();

    await userEvent.click(within(dialog).getByRole('button', { name: ACTIVATE_50_EN }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The plan price has changed.',
    );
    await waitFor(() => expect(plansLoads()).toBeGreaterThan(before));
  });

  it('says "record payment" for a member who is already active', async () => {
    renderDetail('en', { ...pending, status: 'active', paidUntil: '2027-01-22' });

    expect(screen.getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
  });
});

describe('storno', () => {
  async function openStorno() {
    payments = [listItemOf({ id: 'newest' })];
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: 'Reverse' }));
    return screen.getByRole('dialog', { name: 'Reverse payment' });
  }

  it('gives focus back to Reverse after cancelling', async () => {
    const dialog = await openStorno();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Reverse' })).toHaveFocus());
  });

  it('needs a reason before reversing', async () => {
    const dialog = await openStorno();

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'ab');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reverse payment' }));

    expect(
      await within(dialog).findByText('Write a reason of at least 3 characters.'),
    ).toBeInTheDocument();
    expect(client.api.POST).not.toHaveBeenCalled();
  });

  it('reverses with the reason and a key, then says so', async () => {
    client.api.POST.mockResolvedValue(
      ok(
        {
          payment: paymentOf({ id: 'storno', stornoOf: 'newest', amountFeninga: -5000 }),
          membership: { ...membership, cancelledAt: '2026-12-24T10:00:00.000Z' },
          member: pending,
        } satisfies RecordedPayment,
        201,
      ),
    );
    const dialog = await openStorno();

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Entered twice{Enter}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(client.api.POST).toHaveBeenCalledWith('/api/v1/payments/{id}/storno', {
      params: { path: { id: 'newest' } },
      body: { reason: 'Entered twice', idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/) },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Payment reversed.');
  });

  it('explains when a later payment must be reversed first', async () => {
    client.api.POST.mockResolvedValue(failure('STORNO_NOT_LATEST', 409));
    const dialog = await openStorno();

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Wrong plan{Enter}');

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "Reverse this member's later payments first.",
    );
  });
});
