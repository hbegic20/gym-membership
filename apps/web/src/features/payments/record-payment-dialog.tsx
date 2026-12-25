'use client';

import {
  formatMoney,
  PAYMENT_METHODS,
  recordPaymentSchema,
  type Member,
  type Plan,
  type RecordedPayment,
} from '@gym/shared';
import { Button, cn, Dialog, DialogClose, DialogContent, DialogTrigger } from '@gym/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { ApiError, errorMessageKey } from '@/lib/api/errors';
import { activePlansKey, useActivePlans, useRecordPayment } from './api';

const paymentFormSchema = recordPaymentSchema.pick({ planId: true, method: true });

const PLAN_CHANGED_CODES = new Set(['PAYMENT_AMOUNT_MISMATCH', 'PLAN_ARCHIVED', 'PLAN_NOT_FOUND']);

function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

function PlanLength({ plan }: { plan: Plan }) {
  const t = useTranslations('payments');
  if (plan.type === 'visits' && plan.validDays !== null) {
    return <>{t('planVisits', { visits: plan.length, days: plan.validDays })}</>;
  }
  return <>{t('planDays', { days: plan.length })}</>;
}

function Choice({
  name,
  value,
  checked,
  onChange,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        'flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent',
        checked ? 'border-accent-line bg-accent-soft' : 'border-border-strong bg-surface',
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        className="size-4 accent-accent focus-visible:outline-none"
      />
      {children}
    </label>
  );
}

export function RecordPaymentDialog({
  member,
  onRecorded,
}: {
  member: Member;
  onRecorded: (result: RecordedPayment) => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const plans = useActivePlans();
  const recordPayment = useRecordPayment(member.id);
  const form = useForm({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: { planId: '', method: 'cash' as const },
  });
  const planId = useWatch({ control: form.control, name: 'planId' });
  const method = useWatch({ control: form.control, name: 'method' });
  const activePlans = plans.data ?? [];
  const chosenPlan = activePlans.find((plan) => plan.id === planId);
  const activating = member.status === 'pending';

  const submit = form.handleSubmit(async (values) => {
    const plan = activePlans.find((candidate) => candidate.id === values.planId);
    if (!plan) {
      return;
    }
    try {
      const result = await recordPayment.mutateAsync({
        planId: plan.id,
        amountFeninga: plan.priceFeninga,
        method: values.method,
        idempotencyKey,
      });
      setOpen(false);
      onRecorded(result);
    } catch (error) {
      if (error instanceof ApiError && PLAN_CHANGED_CODES.has(error.code)) {
        await queryClient.invalidateQueries({ queryKey: activePlansKey });
      }
      form.setError('root', { message: t(errorMessageKey(error)) });
    }
  });

  const { errors, isSubmitting } = form.formState;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setIdempotencyKey(newIdempotencyKey());
          form.reset({ planId: '', method: 'cash' });
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>{activating ? t('payments.activate') : t('payments.record')}</Button>
      </DialogTrigger>
      <DialogContent
        title={t('payments.dialogTitle')}
        description={t('payments.dialogDescription', { name: member.name })}
        closeLabel={t('payments.close')}
        onOpenAutoFocus={(event) => {
          const firstPlan = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(
            'input[name="planId"]',
          );
          if (firstPlan) {
            event.preventDefault();
            firstPlan.focus();
          }
        }}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-body-sm font-semibold text-text2">
              {t('payments.plan')}
            </legend>
            {plans.isSuccess && activePlans.length === 0 ? (
              <p className="text-body-sm text-muted">{t('payments.noPlans')}</p>
            ) : null}
            {activePlans.map((plan) => (
              <Choice
                key={plan.id}
                name="planId"
                value={plan.id}
                checked={planId === plan.id}
                onChange={() => form.setValue('planId', plan.id)}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-body-sm font-semibold text-ink">{plan.name}</span>
                  <span className="text-caption text-muted">
                    <PlanLength plan={plan} />
                  </span>
                </span>
                <span className="text-body-sm font-semibold whitespace-nowrap text-ink">
                  {formatMoney(plan.priceFeninga, locale, { whole: true })}
                </span>
              </Choice>
            ))}
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-body-sm font-semibold text-text2">
              {t('payments.method')}
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((option) => (
                <Choice
                  key={option}
                  name="method"
                  value={option}
                  checked={method === option}
                  onChange={() => form.setValue('method', option)}
                >
                  <span className="text-body-sm font-semibold text-ink">
                    {t(`payments.methods.${option}`)}
                  </span>
                </Choice>
              ))}
            </div>
          </fieldset>
          {errors.root?.message ? (
            <p role="alert" className="rounded-md bg-danger-bg2 px-3 py-2 text-body-sm text-danger">
              {errors.root.message}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button variant="secondary">{t('payments.cancel')}</Button>
            </DialogClose>
            <Button type="submit" loading={isSubmitting} disabled={!chosenPlan}>
              {chosenPlan
                ? t(activating ? 'payments.activateWithAmount' : 'payments.recordWithAmount', {
                    amount: formatMoney(chosenPlan.priceFeninga, locale, { whole: true }),
                  })
                : activating
                  ? t('payments.activate')
                  : t('payments.record')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
