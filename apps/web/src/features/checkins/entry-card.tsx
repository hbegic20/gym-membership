'use client';

import { formatDate, formatMemberNumber, formatTime, type EntryResult } from '@gym/shared';
import { Button, cn, StatusBadge } from '@gym/ui';
import { useLocale, useTranslations } from 'next-intl';
import { entryTone, initialsOf, mayLetIn, type EntryTone } from './entry-view';

const TONE_STYLES: Record<EntryTone, { panel: string; dot: string }> = {
  ok: { panel: 'border-ok-line bg-ok-bg2', dot: 'bg-ok-dot' },
  warn: { panel: 'border-warn-line bg-warn-bg2', dot: 'bg-warn-dot' },
  denied: { panel: 'border-danger-line bg-danger-bg2', dot: 'bg-danger-dot' },
  pending: { panel: 'border-accent-line bg-accent-soft', dot: 'bg-accent' },
  repeat: { panel: 'border-border bg-subtle', dot: 'bg-muted2' },
  unknown: { panel: 'border-danger-line bg-danger-bg2', dot: 'bg-danger-dot' },
};

function useReasonText(result: EntryResult): string | null {
  const t = useTranslations('checkin');
  const locale = useLocale();
  const { decision, membership, repeatOf } = result;
  if (decision.result === 'repeat') {
    return repeatOf ? t('repeatAt', { time: formatTime(repeatOf.at) }) : null;
  }
  if (decision.reason === null) {
    return null;
  }
  if (decision.reason === 'membership_frozen' && decision.frozenUntil) {
    return t('frozenUntil', { date: formatDate(decision.frozenUntil, locale) });
  }
  const endsOn = decision.endsOn ?? membership?.endsOn;
  return t(`reasons.${decision.reason}`, { date: endsOn ? formatDate(endsOn, locale) : '' });
}

export function EntryCard({
  result,
  code,
  onLetIn,
}: {
  result: EntryResult;
  code: string;
  onLetIn: () => void;
}) {
  const t = useTranslations();
  const tone = entryTone(result);
  const styles = TONE_STYLES[tone];
  const reason = useReasonText(result);
  const { member, membership } = result;

  return (
    <section
      aria-labelledby="entry-result"
      data-tone={tone}
      className={cn('flex flex-col gap-3 rounded-xl border-2 p-5', styles.panel)}
    >
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className={cn('size-4 shrink-0 rounded-pill', styles.dot)} />
        <h2 id="entry-result" className="font-display text-title-1 text-ink">
          {t(`checkin.results.${tone}`)}
        </h2>
      </div>
      {member ? (
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-surface font-display text-title-2 text-ink"
          >
            {initialsOf(member.name)}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <p
              title={member.name}
              className="line-clamp-2 font-display text-title-2 break-words text-ink"
            >
              {member.name}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-code text-text2">
                {formatMemberNumber(member.memberNumber)}
              </span>
              <StatusBadge status={member.status} label={t(`statuses.${member.status}`)} />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="text-code text-ink">{t('checkin.code', { code })}</p>
          <p className="text-body text-text2">{t('checkin.unknownHint')}</p>
        </div>
      )}
      {reason ? <p className="text-heading text-ink">{reason}</p> : null}
      {member && membership ? (
        <p className="flex flex-wrap gap-x-6 gap-y-1 text-body text-text2">
          <span>{t('checkin.plan', { plan: membership.planName })}</span>
          {membership.visitsLeft !== null ? (
            <span>{t('checkin.visitsLeft', { count: membership.visitsLeft })}</span>
          ) : null}
        </p>
      ) : null}
      {mayLetIn(result) ? (
        <Button variant="secondary" className="self-start" onClick={onLetIn}>
          {t('checkin.letIn')}
        </Button>
      ) : null}
    </section>
  );
}
