import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from '../support/a11y';
import { LOCALES, t, useLocale } from '../support/i18n';
import { oneSignInAtATime } from '../support/email-lock';
import { nextCodeTo } from '../support/mailpit';
import { OWNER_EMAIL, RECEPTION_EMAIL, signIn } from '../support/session';

for (const locale of LOCALES) {
  test.describe(`login (${locale})`, () => {
    test.beforeEach(async ({ context }) => {
      await useLocale(context, locale);
    });

    test('signs the owner in with an emailed code after a wrong one', async ({ page, context }) => {
      await page.goto('/login');
      await expect(page.getByRole('heading', { name: t(locale, 'login.title') })).toBeVisible();
      await expectNoA11yViolations(page);

      await page.getByLabel(t(locale, 'login.email')).fill(OWNER_EMAIL);
      await oneSignInAtATime(OWNER_EMAIL, async () => {
        const code = await nextCodeTo(OWNER_EMAIL, () =>
          page.getByRole('button', { name: t(locale, 'login.sendCode') }).click(),
        );
        await expectNoA11yViolations(page);

        await page.getByLabel(t(locale, 'login.code')).fill('000000');
        await page.getByRole('button', { name: t(locale, 'login.signIn') }).click();
        await expect(page.getByText(t(locale, 'login.wrongCode'))).toBeVisible();

        await page.getByLabel(t(locale, 'login.code')).fill(code);
        await page.getByRole('button', { name: t(locale, 'login.signIn') }).click();
        await expect(page).toHaveURL(/\/admin$/);
      });

      await useLocale(context, locale);
      await page.reload();
      await page.getByText('Demo Owner', { exact: true }).click();
      await page.getByRole('button', { name: t(locale, 'account.signOut') }).click();
      await expect(page).toHaveURL(/\/login$/);
    });

    test('sends reception to the reception area', async ({ page }) => {
      await signIn(page, locale, RECEPTION_EMAIL);

      await expect(page).toHaveURL(/\/reception$/);
    });

    test('explains when too many codes were asked for', async ({ page }) => {
      await page.route('**/api/auth/email-otp/send-verification-otp', (route) =>
        route.fulfill({ status: 429, json: { code: 'RATE_LIMITED' } }),
      );
      await page.goto('/login');

      await page.getByLabel(t(locale, 'login.email')).fill(OWNER_EMAIL);
      await page.getByRole('button', { name: t(locale, 'login.sendCode') }).click();

      await expect(page.getByText(t(locale, 'login.tooManyTries'))).toBeVisible();
    });
  });
}
