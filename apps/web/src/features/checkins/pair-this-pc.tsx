'use client';

import { createDeviceSchema, LIMITS } from '@gym/shared';
import { Button, Card, TextField } from '@gym/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { usePairThisPc } from './api';

const nameSchema = createDeviceSchema.pick({ name: true });

export function PairThisPc({ mayPair }: { mayPair: boolean }) {
  const t = useTranslations('checkin.pairing');
  const pair = usePairThisPc();
  const form = useForm({
    resolver: zodResolver(nameSchema),
    defaultValues: { name: t('defaultName') },
  });

  const submit = form.handleSubmit(async ({ name }) => {
    try {
      await pair.mutateAsync(name);
    } catch {
      form.setError('root', { message: t('failed') });
    }
  });

  const { errors, isSubmitting } = form.formState;
  return (
    <Card className="flex max-w-xl flex-col gap-4">
      <h2 className="font-display text-title-2 text-ink">{t('title')}</h2>
      {mayPair ? (
        <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
          <p className="text-body text-text2">{t('description')}</p>
          <TextField
            label={t('name')}
            hint={t('nameHint')}
            autoComplete="off"
            maxLength={LIMITS.deviceNameLength}
            error={errors.name ? t('nameInvalid') : undefined}
            {...form.register('name')}
          />
          {errors.root?.message ? (
            <p role="alert" className="rounded-md bg-danger-bg2 px-3 py-2 text-body-sm text-danger">
              {errors.root.message}
            </p>
          ) : null}
          <Button type="submit" className="self-start" loading={isSubmitting}>
            {t('submit')}
          </Button>
        </form>
      ) : (
        <p className="text-body text-text2">{t('askOwner')}</p>
      )}
    </Card>
  );
}
