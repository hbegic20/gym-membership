'use client';

import { createMemberSchema, type Member } from '@gym/shared';
import { Button, Dialog, DialogClose, DialogContent, DialogTrigger, TextField } from '@gym/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { errorMessageKey } from '@/lib/api/errors';
import { useCreateMember } from './api';

function emptyAsUndefined(value: string): string | undefined {
  return value.trim() === '' ? undefined : value;
}

export function AddMemberDialog({ onAdded }: { onAdded: (member: Member) => void }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const createMember = useCreateMember();
  const form = useForm({
    resolver: zodResolver(createMemberSchema),
    defaultValues: { name: '', phone: undefined },
  });

  const submit = form.handleSubmit(async (values) => {
    try {
      const member = await createMember.mutateAsync(values);
      setOpen(false);
      form.reset();
      onAdded(member);
    } catch (error) {
      form.setError('root', { message: t(errorMessageKey(error)) });
    }
  });

  const { errors, isSubmitting } = form.formState;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>{t('members.add')}</Button>
      </DialogTrigger>
      <DialogContent
        title={t('members.addDialog.title')}
        description={t('members.addDialog.description')}
        closeLabel={t('members.addDialog.close')}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          form.setFocus('name');
        }}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <TextField
            label={t('members.addDialog.name')}
            autoComplete="off"
            error={errors.name ? t('members.addDialog.nameInvalid') : undefined}
            {...form.register('name')}
          />
          <TextField
            label={t('members.addDialog.phone')}
            type="tel"
            inputMode="tel"
            autoComplete="off"
            error={errors.phone ? t('members.addDialog.phoneInvalid') : undefined}
            {...form.register('phone', { setValueAs: emptyAsUndefined })}
          />
          {errors.root?.message ? (
            <p role="alert" className="rounded-md bg-danger-bg2 px-3 py-2 text-body-sm text-danger">
              {errors.root.message}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button variant="secondary">{t('members.addDialog.cancel')}</Button>
            </DialogClose>
            <Button type="submit" loading={isSubmitting}>
              {t('members.addDialog.submit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
