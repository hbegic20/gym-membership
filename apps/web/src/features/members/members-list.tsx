'use client';

import {
  formatDate,
  formatMemberNumber,
  MEMBER_STATUSES,
  type Member,
  type MemberStatus,
} from '@gym/shared';
import { Button, Card, FilterChips, StatusBadge, TextField } from '@gym/ui';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { errorMessageKey } from '@/lib/api/errors';
import { useMembers } from './api';
import { useDebouncedValue } from './use-debounced-value';

export const SEARCH_DELAY_MS = 300;

type StatusFilter = MemberStatus | 'all';

export interface MembersListProps {
  initialQuery: string;
  initialStatus: MemberStatus | undefined;
}

function PaidUntil({ member }: { member: Member }) {
  const t = useTranslations('members');
  const locale = useLocale();
  return <>{member.paidUntil ? formatDate(member.paidUntil, locale) : t('none')}</>;
}

function MemberRows({ members }: { members: Member[] }) {
  const t = useTranslations();
  return (
    <>
      <table className="hidden w-full text-left md:table">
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
            <tr key={member.id} className="border-t border-subtle">
              <td className="px-4 py-3 font-mono text-code text-text2">
                {formatMemberNumber(member.memberNumber)}
              </td>
              <td className="px-4 py-3 text-body-sm font-semibold text-ink">{member.name}</td>
              <td className="px-4 py-3 text-body-sm text-text2">
                {member.phone ?? t('members.none')}
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={member.status} label={t(`statuses.${member.status}`)} />
              </td>
              <td className="px-4 py-3 text-body-sm text-text2">
                <PaidUntil member={member} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col md:hidden">
        {members.map((member) => (
          <li
            key={member.id}
            className="flex flex-col gap-1 border-t border-subtle px-4 py-3 first:border-t-0"
          >
            <div className="flex items-start justify-between gap-3">
              <span className="text-body-sm font-semibold text-ink">{member.name}</span>
              <StatusBadge status={member.status} label={t(`statuses.${member.status}`)} />
            </div>
            <span className="font-mono text-code text-text2">
              {formatMemberNumber(member.memberNumber)}
            </span>
            <span className="text-caption text-muted">
              {member.phone ?? t('members.none')} · {t('members.columns.paidUntil')}{' '}
              <PaidUntil member={member} />
            </span>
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

function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-10 text-center">
      <p className="text-heading text-ink">{title}</p>
      <p className="text-body-sm text-muted">{hint}</p>
    </div>
  );
}

export function MembersList({ initialQuery, initialStatus }: MembersListProps) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(initialQuery);
  const [status, setStatus] = useState<StatusFilter>(initialStatus ?? 'all');
  const q = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q) {
      params.set('q', q);
    }
    if (status !== 'all') {
      params.set('status', status);
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [q, status, pathname, router]);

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
            <EmptyState title={t('members.noMatches')} hint={t('members.noMatchesHint')} />
          ) : (
            <EmptyState title={t('members.empty')} hint={t('members.emptyHint')} />
          )
        ) : (
          <MemberRows members={rows} />
        )}
      </Card>
      <p aria-live="polite" className="text-caption text-muted">
        {members.isSuccess ? t('members.shown', { count: rows.length }) : null}
      </p>
      {members.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-center"
          loading={members.isFetchingNextPage}
          onClick={() => members.fetchNextPage()}
        >
          {t('members.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
