'use client';

import { LOCALES, localeSchema } from '@gym/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { saveLocale } from '@/features/auth/actions';
import { api } from '@/lib/api/client';
import { errorMessageKey, toApiError } from '@/lib/api/errors';

export function LanguageSwitch() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-body-sm font-semibold text-text2">
        {t('account.language')}
      </label>
      <select
        id={id}
        value={locale}
        disabled={pending}
        aria-busy={pending || undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(event) => {
          const next = localeSchema.safeParse(event.target.value);
          if (!next.success) {
            return;
          }
          setProblem(null);
          startTransition(async () => {
            const { data, error, response } = await api.PATCH('/api/v1/me', {
              body: { locale: next.data },
            });
            if (!data) {
              setProblem(t(errorMessageKey(toApiError(error, response.status))));
              return;
            }
            await saveLocale(data.user.locale);
            router.refresh();
          });
        }}
        className="min-h-11 rounded-md border border-border-strong bg-surface px-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {LOCALES.map((option) => (
          <option key={option} value={option} lang={option}>
            {t(`locales.${option}`)}
          </option>
        ))}
      </select>
      {problem ? (
        <p id={`${id}-problem`} role="alert" className="text-caption text-danger">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
