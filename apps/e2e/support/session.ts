import { expect, type Page } from '@playwright/test';
import { WEB_URL } from './urls';
import { t, useLocale, type Locale } from './i18n';
import { oneSignInAtATime } from './email-lock';
import { nextCodeTo } from './mailpit';

export const OWNER_EMAIL = 'owner@demo-gym.test';
export const RECEPTION_EMAIL = 'reception@demo-gym.test';
export const ownerState = '.auth/owner.json';
export const receptionState = '.auth/reception.json';

export async function signIn(page: Page, locale: Locale, email: string): Promise<void> {
  await useLocale(page.context(), locale);
  await page.goto('/login');
  await page.getByLabel(t(locale, 'login.email')).fill(email);
  await oneSignInAtATime(email, async () => {
    const code = await nextCodeTo(email, () =>
      page.getByRole('button', { name: t(locale, 'login.sendCode') }).click(),
    );
    await page.getByLabel(t(locale, 'login.code')).fill(code);
    await page.getByRole('button', { name: t(locale, 'login.signIn') }).click();
    await expect(page).not.toHaveURL(/\/login/);
  });
}

export async function api<T>(
  page: Page,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  data?: object,
): Promise<T> {
  const response = await page.request.fetch(`${WEB_URL}${path}`, {
    method,
    headers: { Origin: WEB_URL },
    ...(data ? { data } : {}),
  });
  expect(response.ok(), `${method} ${path} answered ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}
