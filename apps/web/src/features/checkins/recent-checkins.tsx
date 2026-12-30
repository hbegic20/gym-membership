'use client';

import { formatTime } from '@gym/shared';
import { cn } from '@gym/ui';
import { useTranslations } from 'next-intl';
import { useRecentCheckins } from './api';
import { toneOf, type EntryTone } from './entry-view';

const TONE_DOT: Record<EntryTone, string> = {
  ok: 'bg-ok-dot',
  warn: 'bg-warn-dot',
  denied: 'bg-danger-dot',
  pending: 'bg-accent',
  repeat: 'bg-muted2',
  unknown: 'bg-danger-dot',
};

export function RecentCheckins() {
  const t = useTranslations('checkin');
  const { data: items } = useRecentCheckins();
  if (!items || items.length === 0) {
    return null;
  }
  return (
    <section
      aria-labelledby="recent-scans"
      className="flex min-w-0 flex-col gap-2 lg:w-80 lg:shrink-0"
    >
      <h2 id="recent-scans" className="text-label text-muted uppercase">
        {t('recent')}
      </h2>
      <ol className="flex flex-col gap-1">
        {items.map((item) => {
          const tone = toneOf(item.result, item.reason);
          return (
            <li
              key={item.id}
              title={item.member.name}
              className="flex min-w-0 flex-col rounded-md border border-border bg-surface px-3 py-1.5"
            >
              <span className="truncate text-body-sm font-semibold text-ink">
                {item.member.name}
              </span>
              <span className="flex items-center gap-2 text-caption text-muted">
                <span
                  aria-hidden="true"
                  className={cn('size-2 shrink-0 rounded-pill', TONE_DOT[tone])}
                />
                <span className="text-code">{formatTime(item.at)}</span>
                <span className="truncate">{t(`results.${tone}`)}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
