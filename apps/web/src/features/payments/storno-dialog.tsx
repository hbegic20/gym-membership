'use client';

import {
  formatDate,
  formatMoney,
  LIMITS,
  stornoPaymentSchema,
  type Payment,
  type RecordedPayment,
} from '@gym/shared';
import { ConfirmDialog, TextField } from '@gym/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { errorMessageKey } from '@/lib/api/errors';
import { useStorno } from './api';

const reasonSchema = stornoPaymentSchema.pick({ reason: true });

export function StornoDialog({
  memberId,
  payment,
  onClose,
  onReversed,
}: {
  memberId: string;
  payment: Payment;
  onClose: () => void;
  onReversed: (result: RecordedPayment) => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const storno = useStorno(memberId);
  const form = useForm({ resolver: zodResolver(reasonSchema), defaultValues: { reason: '' } });

  const confirm = form.handleSubmit(async ({ reason }) => {
    try {
      const result = await storno.mutateAsync({ paymentId: payment.id, reason, idempotencyKey });
      onReversed(result);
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
      title={t('storno.title')}
      description={t('storno.description', {
        amount: formatMoney(payment.amountFeninga, locale),
        date: formatDate(payment.createdAt, locale),
      })}
      confirmLabel={t('storno.confirm')}
      cancelLabel={t('storno.cancel')}
      closeLabel={t('storno.close')}
      tone="danger"
      loading={isSubmitting}
      onConfirm={() => void confirm()}
      onCloseAutoFocus={(event) => event.preventDefault()}
    >
      <TextField
        label={t('storno.reason')}
        hint={t('storno.reasonHint')}
        autoComplete="off"
        maxLength={LIMITS.stornoReasonMax}
        error={errors.reason ? t('storno.reasonInvalid') : undefined}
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
