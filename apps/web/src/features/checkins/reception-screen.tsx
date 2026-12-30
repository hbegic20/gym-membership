'use client';

import type { EntryResult } from '@gym/shared';
import { Button, Card, TextField } from '@gym/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { ApiError, errorMessageKey } from '@/lib/api/errors';
import { currentDeviceKey, recentCheckinsKey, scanCode, useCurrentDevice } from './api';
import { EntryCard } from './entry-card';
import { OverrideDialog } from './override-dialog';
import { PairThisPc } from './pair-this-pc';
import { RecentCheckins } from './recent-checkins';
import { useScanner } from './use-scanner';

type Shown =
  | { kind: 'waiting' }
  | { kind: 'checking'; key: string }
  | { kind: 'result'; key: string; code: string; result: EntryResult }
  | { kind: 'problem'; key: string; message: string };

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
  const [lettingIn, setLettingIn] = useState<EntryResult | null>(null);

  const show = useCallback(
    (code: string, result: EntryResult) => {
      setShown({ kind: 'result', key: crypto.randomUUID(), code, result });
      void queryClient.invalidateQueries({ queryKey: recentCheckinsKey });
    },
    [queryClient],
  );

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

      <RecentCheckins />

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
