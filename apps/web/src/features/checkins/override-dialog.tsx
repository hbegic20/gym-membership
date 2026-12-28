'use client';

import { LIMITS, overrideCheckinSchema, type EntryResult } from '@gym/shared';
import { ConfirmDialog, TextField } from '@gym/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { errorMessageKey } from '@/lib/api/errors';
import { useOverride } from './api';

const reasonSchema = overrideCheckinSchema.pick({ reason: true });

export function OverrideDialog({
  checkinId,
  memberName,
  onClose,
  onLetIn,
}: {
  checkinId: string;
  memberName: string;
  onClose: () => void;
  onLetIn: (result: EntryResult) => void;
}) {
  const t = useTranslations();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const override = useOverride();
  const form = useForm({ resolver: zodResolver(reasonSchema), defaultValues: { reason: '' } });

  const confirm = form.handleSubmit(async ({ reason }) => {
    try {
      onLetIn(await override.mutateAsync({ checkinId, reason, idempotencyKey }));
    } catch (error) {
      form.setError('root', { message: t(errorMessageKey(error)) });
    }
  });

  const { errors, isSubmitting } = form.formState;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      title={t('checkin.override.title', { name: memberName })}
      description={t('checkin.override.description')}
      confirmLabel={t('checkin.override.confirm')}
      cancelLabel={t('checkin.override.cancel')}
      closeLabel={t('checkin.override.close')}
      loading={isSubmitting}
      onConfirm={() => void confirm()}
      onCloseAutoFocus={(event) => event.preventDefault()}
    >
      <TextField
        label={t('checkin.override.reason')}
        hint={t('checkin.override.reasonHint')}
        autoComplete="off"
        maxLength={LIMITS.overrideReasonMax}
        error={errors.reason ? t('checkin.override.reasonInvalid') : undefined}
        {...form.register('reason')}
      />
      {errors.root?.message ? (
        <p role="alert" className="rounded-md bg-danger-bg2 px-3 py-2 text-body-sm text-danger">
          {errors.root.message}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
