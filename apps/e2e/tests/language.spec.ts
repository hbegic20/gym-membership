import { LOCALES, type Me } from '@gym/shared';
import { expect, test } from '@playwright/test';
import { t } from '../support/i18n';
import { api, RECEPTION_EMAIL, signIn } from '../support/session';

test('keeps the language chosen in the menu after signing in again', async ({ page, context }) => {
  const [firstLocale] = LOCALES;
  await signIn(page, firstLocale, RECEPTION_EMAIL);
  const before = await api<Me>(page, 'GET', '/api/v1/me');
  const original = before.user.locale;
  const chosen = LOCALES.find((locale) => locale !== original) ?? original;

  try {
    await page.goto('/reception');
    await page.getByText(before.user.name, { exact: true }).click();
    await page.getByLabel(t(original, 'account.language')).selectOption(chosen);
    await expect(page.getByRole('heading', { name: t(chosen, 'reception.title') })).toBeVisible();

    await page.getByRole('button', { name: t(chosen, 'account.signOut') }).click();
    await expect(page).toHaveURL(/\/login$/);
    await context.clearCookies();

    await signIn(page, firstLocale, RECEPTION_EMAIL);
    await expect(page.getByRole('heading', { name: t(chosen, 'reception.title') })).toBeVisible();
  } finally {
    await api<Me>(page, 'PATCH', '/api/v1/me', { locale: original });
  }
});
