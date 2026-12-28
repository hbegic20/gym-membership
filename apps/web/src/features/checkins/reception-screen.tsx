'use client';

import { formatTime, type EntryResult } from '@gym/shared';
import { Card, cn } from '@gym/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useId, useState } from 'react';
import { ApiError, errorMessageKey } from '@/lib/api/errors';
import { currentDeviceKey, scanCode, useCurrentDevice } from './api';
import { EntryCard } from './entry-card';
import { entryTone, RESULT_WORD, type EntryTone } from './entry-view';
import { OverrideDialog } from './override-dialog';
import { PairThisPc } from './pair-this-pc';
import { useScanner } from './use-scanner';

const RECENT_LIMIT = 5;

const RECENT_DOT: Record<EntryTone, string> = {
  ok: 'bg-ok-dot',
  warn: 'bg-warn-dot',
  denied: 'bg-danger-dot',
  pending: 'bg-accent',
  repeat: 'bg-muted2',
  unknown: 'bg-danger-dot',
};

type Shown = { kind: 'result'; result: EntryResult } | { kind: 'problem'; message: string };

interface RecentScan {
  key: string;
  time: string;
  name: string | null;
  tone: EntryTone;
}

export function ReceptionScreen({ mayPair }: { mayPair: boolean }) {
  const device = useCurrentDevice();
  if (device.isPending) {
    return null;
  }
  if (!device.data) {
    return <PairThisPc mayPair={mayPair} />;
  }
  return <ScanDesk />;
}

function ScanDesk() {
  const t = useTranslations();
  const queryClient = useQueryClient();
  const fieldId = useId();
  const [shown, setShown] = useState<Shown | null>(null);
  const [recent, setRecent] = useState<RecentScan[]>([]);
  const [lettingIn, setLettingIn] = useState<EntryResult | null>(null);

  const show = useCallback((result: EntryResult) => {
    setShown({ kind: 'result', result });
    setRecent((scans) =>
      [
        {
          key: crypto.randomUUID(),
          time: formatTime(result.checkin?.at ?? new Date()),
          name: result.member?.name ?? null,
          tone: entryTone(result),
        },
        ...scans,
      ].slice(0, RECENT_LIMIT),
    );
  }, []);

  const onScan = useCallback(
    async (code: string) => {
      try {
        show(await scanCode({ code, idempotencyKey: crypto.randomUUID() }));
      } catch (error) {
        if (error instanceof ApiError && error.code === 'DEVICE_NOT_PAIRED') {
          await queryClient.invalidateQueries({ queryKey: currentDeviceKey });
          return;
        }
        setShown({
          kind: 'problem',
          message:
            error instanceof ApiError ? t(errorMessageKey(error)) : t('checkin.noConnection'),
        });
      }
    },
    [queryClient, show, t],
  );

  const scanner = useScanner({ onScan, paused: lettingIn !== null });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <label htmlFor={fieldId} className="text-body-sm font-semibold text-text2">
          {t('checkin.scanLabel')}
        </label>
        <input
          id={fieldId}
          aria-describedby={`${fieldId}-hint`}
          className="min-h-14 w-full rounded-lg border-2 border-accent-line bg-surface px-4 text-heading text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          {...scanner.inputProps}
        />
        <p id={`${fieldId}-hint`} className="text-caption text-muted">
          {scanner.busy ? t('checkin.checking') : t('checkin.scanHint')}
        </p>
      </div>

      <div aria-live="polite">
        {shown === null ? (
          <Card className="flex min-h-48 items-center justify-center">
            <p className="text-heading text-muted">{t('checkin.waiting')}</p>
          </Card>
        ) : shown.kind === 'problem' ? (
          <p
            role="alert"
            className="rounded-xl border-2 border-danger-line bg-danger-bg2 p-6 text-heading text-danger"
          >
            {shown.message}
          </p>
        ) : (
          <EntryCard result={shown.result} onLetIn={() => setLettingIn(shown.result)} />
        )}
      </div>

      {recent.length > 0 ? (
        <section aria-labelledby={`${fieldId}-recent`} className="flex flex-col gap-2">
          <h2 id={`${fieldId}-recent`} className="text-label text-muted uppercase">
            {t('checkin.recent')}
          </h2>
          <ol className="flex flex-wrap gap-2">
            {recent.map((scan) => (
              <li
                key={scan.key}
                className="flex items-center gap-2 rounded-pill border border-border bg-surface px-3 py-1 text-body-sm text-text2"
              >
                <span
                  aria-hidden="true"
                  className={cn('size-2 rounded-pill', RECENT_DOT[scan.tone])}
                />
                <span className="text-code">{scan.time}</span>
                <span className="text-ink">{scan.name ?? t('checkin.results.unknown')}</span>
                <span className="text-caption text-muted">
                  {t(`checkin.results.${RESULT_WORD[scan.tone]}`)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {lettingIn?.checkin && lettingIn.member ? (
        <OverrideDialog
          checkinId={lettingIn.checkin.id}
          memberName={lettingIn.member.name}
          onClose={() => setLettingIn(null)}
          onLetIn={(result) => {
            setLettingIn(null);
            show(result);
          }}
        />
      ) : null}
    </div>
  );
}
