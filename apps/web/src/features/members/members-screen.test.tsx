import type { Member, MemberList } from '@gym/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import bs from '../../../messages/bs.json';
import en from '../../../messages/en.json';
import { MembersScreen } from './members-screen';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
const client = vi.hoisted(() => ({ api: { GET: vi.fn(), POST: vi.fn() } }));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/members',
}));
vi.mock('@/lib/api/client', () => client);

function member(overrides: Partial<Member>): Member {
  return {
    id: '019b1a2c-3d4e-7f00-8a00-000000000001',
    memberNumber: 7,
    name: 'Alex Adams',
    phone: '061 123 456',
    photoUrl: null,
    status: 'unpaid',
    paidUntil: '2026-12-01',
    hasLogin: false,
    createdAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

const alex = member({});
const sam = member({
  id: '019b1a2c-3d4e-7f00-8a00-000000000002',
  memberNumber: 8,
  name: 'Sam Smith',
  phone: null,
  status: 'pending',
  paidUntil: null,
});

function page(items: Member[], nextCursor: string | null = null) {
  const data: MemberList = { items, nextCursor };
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

function lastQuery() {
  return client.api.GET.mock.calls.at(-1)?.[1]?.params?.query as Record<string, unknown>;
}

function renderScreen(locale: 'en' | 'bs' = 'en') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bs}>
        <MembersScreen initialQuery="" initialStatus={undefined} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/admin/members');
  client.api.GET.mockResolvedValue(page([alex, sam]));
});

describe('members list', () => {
  it('shows each member with number, status word and paid-until date in English', async () => {
    renderScreen('en');

    const table = await screen.findByRole('table');
    const alexRow = within(table).getByText('Alex Adams').closest('tr') as HTMLElement;
    expect(within(alexRow).getByText('MBR-0007')).toBeInTheDocument();
    expect(within(alexRow).getByText('Unpaid')).toBeInTheDocument();
    expect(within(alexRow).getByText('1 Dec 2026')).toBeInTheDocument();
    const samRow = within(table).getByText('Sam Smith').closest('tr') as HTMLElement;
    expect(within(samRow).getByText('Pending activation')).toBeInTheDocument();
    expect(screen.getByText('2 members shown')).toBeInTheDocument();
  });

  it('uses the Bosnian words, date format and plural', async () => {
    renderScreen('bs');

    const table = await screen.findByRole('table');
    expect(within(table).getByText('Neplaćeno')).toBeInTheDocument();
    expect(within(table).getByText('1. 12. 2026.')).toBeInTheDocument();
    expect(screen.getByText('Prikazana 2 člana')).toBeInTheDocument();
  });

  it('searches after typing stops and keeps the search in the address', async () => {
    renderScreen();
    await screen.findByRole('table');

    await userEvent.type(screen.getByLabelText('Search'), '  mbr-0007 ');

    await waitFor(() => expect(lastQuery()).toMatchObject({ q: 'mbr-0007' }));
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      '/admin/members?q=mbr-0007',
    );
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('filters by status', async () => {
    renderScreen();
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Unpaid' }));

    await waitFor(() => expect(lastQuery()).toMatchObject({ status: 'unpaid' }));
    expect(screen.getByRole('button', { name: 'Unpaid' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('loads the next page with the cursor', async () => {
    client.api.GET.mockResolvedValueOnce(page([alex], 'next-page'));
    client.api.GET.mockResolvedValueOnce(page([sam]));
    renderScreen();

    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findAllByText('Sam Smith')).not.toHaveLength(0);
    expect(lastQuery()).toMatchObject({ cursor: 'next-page' });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(screen.getByText('2 members shown')).toHaveFocus();
  });

  it('tells an empty gym apart from a search without matches', async () => {
    client.api.GET.mockResolvedValue(page([]));
    renderScreen();

    expect(await screen.findByText('No members yet')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search'), 'nobody');
    expect(await screen.findByText('No members match')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByLabelText('Search')).toHaveValue('');
    expect(await screen.findByText('No members yet')).toBeInTheDocument();
  });

  it('explains a failed load in the user’s language and can try again', async () => {
    client.api.GET.mockResolvedValueOnce({
      data: undefined,
      error: { code: 'RATE_LIMITED', message: 'Too many requests.' },
      response: new Response(null, { status: 429 }),
    });
    renderScreen();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Too many requests. Wait a moment, then try again.');

    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });
});

describe('adding a member', () => {
  async function openDialog() {
    renderScreen();
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));
    return screen.getByRole('dialog', { name: 'New member' });
  }

  it('starts in the name field', async () => {
    const dialog = await openDialog();

    expect(within(dialog).getByLabelText('Full name')).toHaveFocus();
  });

  it('asks for a name and a valid phone before sending', async () => {
    const dialog = await openDialog();

    await userEvent.type(within(dialog).getByLabelText('Phone (optional)'), 'call me');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add member' }));

    expect(await within(dialog).findByText("Enter the member's name.")).toBeInTheDocument();
    expect(
      within(dialog).getByText('Enter a phone number with 6 to 15 digits.'),
    ).toBeInTheDocument();
    expect(client.api.POST).not.toHaveBeenCalled();
  });

  it('adds a member without a phone, closes, says so and refreshes the list', async () => {
    client.api.POST.mockResolvedValue({
      data: member({ name: 'Ana Alić', memberNumber: 42, phone: null, status: 'pending' }),
      error: undefined,
      response: new Response(null, { status: 201 }),
    });
    const dialog = await openDialog();
    const loadsBefore = client.api.GET.mock.calls.length;

    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Ana Alić');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add member' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(client.api.POST).toHaveBeenCalledWith('/api/v1/members', { body: { name: 'Ana Alić' } });
    expect(screen.getByRole('status')).toHaveTextContent('New member: Ana Alić, MBR-0042.');
    await waitFor(() => expect(client.api.GET.mock.calls.length).toBeGreaterThan(loadsBefore));
  });

  it('keeps the dialog open and explains a server error', async () => {
    client.api.POST.mockResolvedValue({
      data: undefined,
      error: { code: 'FORBIDDEN', message: 'Forbidden.' },
      response: new Response(null, { status: 403 }),
    });
    const dialog = await openDialog();

    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Ana Alić');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add member' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "You don't have access to this.",
    );
  });
});
