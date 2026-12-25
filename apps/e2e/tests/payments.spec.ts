import {
  addDays,
  calendarToday,
  formatDate,
  formatMoney,
  type Me,
  type PaymentList,
  type Plan,
} from '@gym/shared';
import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from '../support/a11y';
import { LOCALES, t, useLocale, type Locale } from '../support/i18n';
import { createMember } from '../support/members';
import { api, ownerState } from '../support/session';

test.use({ storageState: ownerState });

async function monthlyPlan(page: Page): Promise<Plan> {
  const { items } = await api<{ items: Plan[] }>(page, 'GET', '/api/v1/plans');
  const plan = items.find((candidate) => candidate.name === 'Monthly');
  if (!plan) {
    throw new Error('The seeded gym has no Monthly plan. Run pnpm --filter db reset.');
  }
  return plan;
}

function paidUntil(locale: Locale, days: number): string {
  return formatDate(addDays(calendarToday(), days - 1), locale);
}

async function pay(page: Page, locale: Locale, plan: Plan, trigger: string, submit: string) {
  await page.getByRole('button', { name: t(locale, trigger) }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: new RegExp(plan.name) }).check();
  const amount = formatMoney(plan.priceFeninga, locale, { whole: true });
  await dialog.getByRole('button', { name: t(locale, submit, { amount }) }).click();
  await expect(dialog).toBeHidden();
}

for (const locale of LOCALES) {
  test(`activates, renews and reverses a payment (${locale})`, async ({ page, context }) => {
    await useLocale(context, locale);
    const plan = await monthlyPlan(page);
    const member = await createMember(page);
    await page.goto(`/admin/members/${member.id}`);
    await expect(page.getByText(t(locale, 'statuses.pending'))).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole('button', { name: t(locale, 'payments.activate') }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoA11yViolations(page);
    await page.keyboard.press('Escape');

    await pay(page, locale, plan, 'payments.activate', 'payments.activateWithAmount');
    await expect(page.getByText(t(locale, 'statuses.active'), { exact: true })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(
      t(locale, 'payments.recorded', { date: paidUntil(locale, plan.length) }),
    );

    await pay(page, locale, plan, 'payments.record', 'payments.recordWithAmount');
    await expect(page.getByRole('status')).toHaveText(
      t(locale, 'payments.recorded', { date: paidUntil(locale, plan.length * 2) }),
    );

    await page.getByRole('button', { name: t(locale, 'payments.reverse') }).click();
    const storno = page.getByRole('dialog', { name: t(locale, 'storno.title') });
    await expectNoA11yViolations(page);
    await storno.getByLabel(t(locale, 'storno.reason')).fill('E2E reversal');
    await storno.getByRole('button', { name: t(locale, 'storno.confirm') }).click();
    await expect(page.getByRole('status')).toHaveText(t(locale, 'storno.done'));
    await expect(page.getByText(t(locale, 'payments.reversal'), { exact: true })).toBeVisible();
    await expect(page.getByText(t(locale, 'payments.reversed'), { exact: true })).toBeVisible();
    await expect(page.getByText(paidUntil(locale, plan.length), { exact: true })).toBeVisible();
  });
}

test('records one payment when the button is clicked twice', async ({ page, context }) => {
  const [locale] = LOCALES;
  await useLocale(context, locale);
  const plan = await monthlyPlan(page);
  const member = await createMember(page);
  await page.goto(`/admin/members/${member.id}`);

  await page.getByRole('button', { name: t(locale, 'payments.activate') }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: new RegExp(plan.name) }).check();
  const amount = formatMoney(plan.priceFeninga, locale, { whole: true });
  await dialog
    .getByRole('button', { name: t(locale, 'payments.activateWithAmount', { amount }) })
    .dblclick();
  await expect(dialog).toBeHidden();

  const history = await api<PaymentList>(page, 'GET', `/api/v1/payments?memberId=${member.id}`);
  expect(history.items).toHaveLength(1);
});

test('keeps the signed-in owner’s session valid for the API', async ({ page }) => {
  const me = await api<Me>(page, 'GET', '/api/v1/me');

  expect(me.user.role).toBe('owner');
});
