'use client';

import { formatTime, type EntryResult } from '@gym/shared';
import { Button, Card, cn, TextField } from '@gym/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { ApiError, errorMessageKey } from '@/lib/api/errors';
import { currentDeviceKey, scanCode, useCurrentDevice } from './api';
import { EntryCard } from './entry-card';
import { entryTone, type EntryTone } from './entry-view';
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

type Shown =
  | { kind: 'waiting' }
  | { kind: 'checking'; key: string }
  | { kind: 'result'; key: string; code: string; result: EntryResult }
  | { kind: 'problem'; key: string; message: string };

interface RecentScan {
  key: string;
  time: string;
  label: string;
  tone: EntryTone;
}

export function ReceptionScreen({ mayPair }: { mayPair: boolean }) {
  const t = useTranslations('checkin');
  const device = useCurrentDevice();
  if (device.isPending) {
    return <DeskSkeleton />;
  }
  if (device.isError) {
    return (
      <Card className="flex max-w-xl flex-col gap-4">
        <p role="alert" className="text-body text-danger">
          {t('deviceCheckFailed')}
        </p>
        <Button variant="secondary" className="self-start" onClick={() => void device.refetch()}>
          {t('retry')}
        </Button>
      </Card>
    );
  }
  if (device.data === null) {
    return <PairThisPc mayPair={mayPair} />;
  }
  return <ScanDesk />;
}

function DeskSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4">
      <div className="h-20 rounded-lg bg-subtle motion-safe:animate-pulse" />
      <div className="h-56 rounded-xl bg-subtle motion-safe:animate-pulse" />
    </div>
  );
}

function ScanDesk() {
  const t = useTranslations();
  const queryClient = useQueryClient();
  const [shown, setShown] = useState<Shown>({ kind: 'waiting' });
  const [recent, setRecent] = useState<RecentScan[]>([]);
  const [lettingIn, setLettingIn] = useState<EntryResult | null>(null);

  const show = useCallback((code: string, result: EntryResult) => {
    const key = crypto.randomUUID();
    setShown({ kind: 'result', key, code, result });
    setRecent((scans) =>
      [
        {
          key,
          time: formatTime(result.checkin?.at ?? new Date()),
          label: result.member?.name ?? code,
          tone: entryTone(result),
        },
        ...scans,
      ].slice(0, RECENT_LIMIT),
    );
  }, []);

  const onScan = useCallback(
    async (code: string) => {
      setLettingIn(null);
      setShown({ kind: 'checking', key: crypto.randomUUID() });
      try {
        show(code, await scanCode({ code, idempotencyKey: crypto.randomUUID() }));
      } catch (error) {
        if (error instanceof ApiError && error.code === 'DEVICE_NOT_PAIRED') {
          await queryClient.invalidateQueries({ queryKey: currentDeviceKey });
          return;
        }
        setShown({
          kind: 'problem',
          key: crypto.randomUUID(),
          message:
            error instanceof ApiError ? t(errorMessageKey(error)) : t('checkin.noConnection'),
        });
      }
    },
    [queryClient, show, t],
  );

  const scanner = useScanner({ onScan, paused: lettingIn !== null });

  return (
    <div className="flex flex-col gap-5 lg:flex-row">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <TextField
          variant="large"
          label={t('checkin.scanLabel')}
          hint={scanner.busy ? t('checkin.checking') : t('checkin.scanHint')}
          {...scanner.inputProps}
        />
        <div aria-live="polite">
          {shown.kind === 'waiting' ? (
            <Card className="flex min-h-40 items-center justify-center">
              <p className="text-heading text-muted">{t('checkin.waiting')}</p>
            </Card>
          ) : shown.kind === 'checking' ? (
            <Card key={shown.key} className="flex min-h-40 items-center justify-center">
              <p className="font-display text-title-2 text-text2">{t('checkin.checking')}</p>
            </Card>
          ) : shown.kind === 'problem' ? (
            <p
              key={shown.key}
              className="rounded-xl border-2 border-danger-line bg-danger-bg2 p-5 text-heading text-danger"
            >
              {shown.message}
            </p>
          ) : (
            <div key={shown.key}>
              <EntryCard
                result={shown.result}
                code={shown.code}
                onLetIn={() => setLettingIn(shown.result)}
              />
            </div>
          )}
        </div>
      </div>

      {recent.length > 0 ? (
        <section
          aria-labelledby="recent-scans"
          className="flex min-w-0 flex-col gap-2 lg:w-80 lg:shrink-0"
        >
          <h2 id="recent-scans" className="text-label text-muted uppercase">
            {t('checkin.recent')}
          </h2>
          <ol className="flex flex-col gap-1">
            {recent.map((scan) => (
              <li
                key={scan.key}
                title={scan.label}
                className="flex min-w-0 flex-col rounded-md border border-border bg-surface px-3 py-1.5"
              >
                <span className="truncate text-body-sm font-semibold text-ink">{scan.label}</span>
                <span className="flex items-center gap-2 text-caption text-muted">
                  <span
                    aria-hidden="true"
                    className={cn('size-2 shrink-0 rounded-pill', RECENT_DOT[scan.tone])}
                  />
                  <span className="text-code">{scan.time}</span>
                  <span className="truncate">{t(`checkin.results.${scan.tone}`)}</span>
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
            show('', result);
          }}
        />
      ) : null}
    </div>
  );
}
