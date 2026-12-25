'use client';

import { requestSignInCodeSchema, signInWithCodeSchema } from '@gym/shared';
import { Button, TextField } from '@gym/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api/client';
import { saveLocale } from './actions';
import { requestSignInCode, signInWithCode } from './api';
import { ROLE_HOME } from './areas';

const codeFormSchema = signInWithCodeSchema.pick({ code: true });

function FormProblem({ message }: { message: string | undefined }) {
  if (!message) {
    return null;
  }
  return (
    <p role="alert" className="rounded-md bg-danger-bg2 px-3 py-2 text-body-sm text-danger">
      {message}
    </p>
  );
}

function EmailStep({ onSent }: { onSent: (email: string) => void }) {
  const t = useTranslations('login');
  const form = useForm({
    resolver: zodResolver(requestSignInCodeSchema),
    defaultValues: { email: '' },
  });
  const submit = form.handleSubmit(async (values) => {
    const result = await requestSignInCode(values);
    if (result === 'ok') {
      onSent(values.email);
      return;
    }
    form.setError('root', { message: t(result) });
  });
  const { errors, isSubmitting } = form.formState;
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label={t('email')}
        type="email"
        autoComplete="email"
        autoFocus
        error={errors.email ? t('invalidEmail') : undefined}
        {...form.register('email')}
      />
      <FormProblem message={errors.root?.message} />
      <Button type="submit" width="full" loading={isSubmitting}>
        {t('sendCode')}
      </Button>
    </form>
  );
}

function CodeStep({ email, onBack }: { email: string; onBack: () => void }) {
  const t = useTranslations('login');
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const form = useForm({ resolver: zodResolver(codeFormSchema), defaultValues: { code: '' } });

  const submit = form.handleSubmit(async ({ code }) => {
    setNotice(null);
    const result = await signInWithCode({ email, code });
    if (result === 'wrongCode') {
      form.setError('code', { type: 'server', message: t('wrongCode') }, { shouldFocus: true });
      return;
    }
    if (result !== 'ok') {
      form.setError('root', { message: t(result) });
      return;
    }
    const { data } = await api.GET('/api/v1/me');
    if (!data) {
      form.setError('root', { message: t('failed') });
      return;
    }
    await saveLocale(data.user.locale);
    router.replace(ROLE_HOME[data.user.role]);
    router.refresh();
  });

  const resend = async () => {
    form.clearErrors();
    const result = await requestSignInCode({ email });
    if (result === 'ok') {
      setNotice(t('newCodeSent'));
      return;
    }
    setNotice(null);
    form.setError('root', { message: t(result) });
  };

  const { errors, isSubmitting } = form.formState;
  const codeError =
    errors.code?.type === 'server'
      ? errors.code.message
      : errors.code
        ? t('invalidCode')
        : undefined;
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-body text-text2">{t('codeSent', { email })}</p>
      <TextField
        label={t('code')}
        hint={t('codeHint')}
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        autoFocus
        error={codeError}
        {...form.register('code')}
      />
      <FormProblem message={errors.root?.message} />
      {notice ? (
        <p role="status" className="text-body-sm text-ok">
          {notice}
        </p>
      ) : null}
      <Button type="submit" width="full" loading={isSubmitting}>
        {t('signIn')}
      </Button>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
        <Button variant="ghost" onClick={onBack}>
          {t('useAnotherEmail')}
        </Button>
        <Button variant="ghost" onClick={resend}>
          {t('sendNewCode')}
        </Button>
      </div>
    </form>
  );
}

export function LoginForm() {
  const [email, setEmail] = useState<string | null>(null);
  return email === null ? (
    <EmailStep onSent={setEmail} />
  ) : (
    <CodeStep email={email} onBack={() => setEmail(null)} />
  );
}
