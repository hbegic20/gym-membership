'use client';

import { formatMemberNumber, type Member, type MemberStatus } from '@gym/shared';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { AddMemberDialog } from './add-member-dialog';
import { MembersList } from './members-list';

export function MembersScreen({
  initialQuery,
  initialStatus,
}: {
  initialQuery: string;
  initialStatus: MemberStatus | undefined;
}) {
  const t = useTranslations('members');
  const [added, setAdded] = useState<Member | null>(null);
  const clearAdded = useCallback(() => setAdded(null), []);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-title-1 text-ink">{t('title')}</h1>
        <AddMemberDialog onAdded={setAdded} />
      </div>
      <p role="status" className="text-body-sm text-ok empty:hidden">
        {added
          ? t('added', { name: added.name, number: formatMemberNumber(added.memberNumber) })
          : null}
      </p>
      <MembersList
        initialQuery={initialQuery}
        initialStatus={initialStatus}
        highlightId={added?.id}
        onFiltersChange={clearAdded}
      />
    </div>
  );
}
