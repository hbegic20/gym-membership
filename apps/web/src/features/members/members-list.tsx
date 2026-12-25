'use client';

import {
  formatDate,
  formatMemberNumber,
  MEMBER_STATUSES,
  type Member,
  type MemberStatus,
} from '@gym/shared';
import { Button, Card, cn, FilterChips, StatusBadge, TextField } from '@gym/ui';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { errorMessageKey } from '@/lib/api/errors';
import { useMembers } from './api';
import { useDebouncedValue } from './use-debounced-value';

export const SEARCH_DELAY_MS = 300;

type StatusFilter = MemberStatus | 'all';

export interface MembersListProps {
  initialQuery: string;
  initialStatus: MemberStatus | undefined;
  highlightId?: string | undefined;
  onFiltersChange?: (() => void) | undefined;
}

function filterUrl(pathname: string, q: string, status: StatusFilter): string {
  const params = new URLSearchParams();
  if (q) {
    params.set('q', q);
  }
  if (status !== 'all') {
    params.set('status', status);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function PaidUntil({ member }: { member: Member }) {
  const t = useTranslations('members');
  const locale = useLocale();
  return <>{member.paidUntil ? formatDate(member.paidUntil, locale) : t('none')}</>;
}

function MemberRows({
  members,
  highlightId,
}: {
  members: Member[];
  highlightId: string | undefined;
}) {
  const t = useTranslations();
  return (
    <>
      <table className="hidden w-full text-left lg:table">
        <thead className="bg-subtle2">
          <tr>
            {(['number', 'name', 'phone', 'status', 'paidUntil'] as const).map((column) => (
              <th key={column} scope="col" className="px-4 py-3 text-label text-muted uppercase">
                {t(`members.columns.${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {members.map((member) => (
            <tr
              key={member.id}
              className={cn(
                'border-t border-subtle',
                member.id === highlightId && 'bg-accent-soft',
              )}
            >
              <td className="px-4 py-3 font-mono text-code whitespace-nowrap text-text2">
                {formatMemberNumber(member.memberNumber)}
              </td>
              <td className="px-4 py-3 text-body-sm font-semibold">
                <Link
                  href={`/admin/members/${member.id}`}
                  className="inline-flex min-h-11 items-center rounded-sm text-ink hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {member.name}
                </Link>
              </td>
              <td className="px-4 py-3 text-body-sm text-text2">
                {member.phone ?? t('members.none')}
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={member.status} label={t(`statuses.${member.status}`)} />
              </td>
              <td className="px-4 py-3 text-body-sm whitespace-nowrap text-text2">
                <PaidUntil member={member} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col lg:hidden">
        {members.map((member) => (
          <li
            key={member.id}
            className={cn(
              'border-t border-subtle first:border-t-0',
              member.id === highlightId && 'bg-accent-soft',
            )}
          >
            <Link
              href={`/admin/members/${member.id}`}
              className="flex flex-col gap-1 px-4 py-3 hover:bg-subtle2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="text-body-sm font-semibold text-ink">{member.name}</span>
                <StatusBadge status={member.status} label={t(`statuses.${member.status}`)} />
              </div>
              <span className="font-mono text-code text-text2">
                {formatMemberNumber(member.memberNumber)}
              </span>
              <span className="text-caption text-muted">
                {member.phone ? `${member.phone} · ` : null}
                {t('members.columns.paidUntil')} <PaidUntil member={member} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function LoadingRows() {
  const t = useTranslations('members');
  return (
    <div className="flex flex-col gap-2 p-4">
      <span role="status" className="sr-only">
        {t('loading')}
      </span>
      {Array.from({ length: 5 }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="h-12 rounded-md bg-subtle motion-safe:animate-pulse"
        />
      ))}
    </div>
  );
}

function EmptyState({ title, hint, action }: { title: string; hint: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <div className="flex flex-col gap-1">
        <p className="text-heading text-ink">{title}</p>
        <p className="text-body-sm text-muted">{hint}</p>
      </div>
      {action}
    </div>
  );
}

export function MembersList({
  initialQuery,
  initialStatus,
  highlightId,
  onFiltersChange,
}: MembersListProps) {
  const t = useTranslations();
  const pathname = usePathname();
  const shownLine = useRef<HTMLParagraphElement>(null);
  const [search, setSearch] = useState(initialQuery);
  const [status, setStatus] = useState<StatusFilter>(initialStatus ?? 'all');
  const q = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);

  useEffect(() => {
    const url = filterUrl(pathname, q, status);
    if (url === `${window.location.pathname}${window.location.search}`) {
      return;
    }
    window.history.replaceState(null, '', url);
    onFiltersChange?.();
  }, [q, status, pathname, onFiltersChange]);

  const members = useMembers({
    q: q || undefined,
    status: status === 'all' ? undefined : status,
  });
  const rows = members.data?.pages.flatMap((page) => page.items) ?? [];
  const filtering = q !== '' || status !== 'all';

  const statusOptions = [
    { value: 'all' as const, label: t('members.all') },
    ...MEMBER_STATUSES.map((value) => ({ value, label: t(`statuses.${value}`) })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <TextField
          label={t('members.search')}
          hint={t('members.searchHint')}
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <FilterChips
          label={t('members.filterLabel')}
          options={statusOptions}
          value={status}
          onChange={setStatus}
        />
      </div>
      <Card className="overflow-hidden p-0 sm:p-0">
        {members.isPending ? (
          <LoadingRows />
        ) : members.isError ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
            <p className="text-heading text-ink">{t('members.loadFailed')}</p>
            <p className="text-body-sm text-muted">{t(errorMessageKey(members.error))}</p>
            <Button variant="secondary" onClick={() => members.refetch()}>
              {t('members.retry')}
            </Button>
          </div>
        ) : rows.length === 0 ? (
          filtering ? (
            <EmptyState
              title={t('members.noMatches')}
              hint={t('members.noMatchesHint')}
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch('');
                    setStatus('all');
                  }}
                >
                  {t('members.clearSearch')}
                </Button>
              }
            />
          ) : (
            <EmptyState title={t('members.empty')} hint={t('members.emptyHint')} />
          )
        ) : (
          <MemberRows members={rows} highlightId={highlightId} />
        )}
      </Card>
      <p
        ref={shownLine}
        tabIndex={-1}
        aria-live="polite"
        className="text-caption text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {members.isSuccess && rows.length > 0 ? t('members.shown', { count: rows.length }) : null}
      </p>
      {members.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-center"
          loading={members.isFetchingNextPage}
          onClick={async () => {
            await members.fetchNextPage();
            shownLine.current?.focus();
          }}
        >
          {t('members.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
