'use server';

import { localeSchema } from '@gym/shared';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS } from '@/i18n/locale';

export async function saveLocale(locale: unknown): Promise<void> {
  const parsed = localeSchema.safeParse(locale);
  if (!parsed.success) {
    return;
  }
  (await cookies()).set(LOCALE_COOKIE, parsed.data, {
    maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    sameSite: 'lax',
    path: '/',
  });
}
