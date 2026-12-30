import { randomUUID } from 'node:crypto';
import type { Member, Plan } from '@gym/shared';
import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from '../support/a11y';
import { LOCALES, t, useLocale, type Locale } from '../support/i18n';
import { createMember } from '../support/members';
import { api, ownerState } from '../support/session';

test.use({ storageState: ownerState, viewport: { width: 1366, height: 650 } });

async function memberWithCard(
  page: Page,
  paid: boolean,
): Promise<{ member: Member; card: string }> {
  const member = await createMember(page);
  const card = `E2E-${randomUUID().slice(0, 8).toUpperCase()}`;
  await api(page, 'POST', `/api/v1/members/${member.id}/credentials`, { type: 'card', code: card });
  if (paid) {
    const { items } = await api<{ items: Plan[] }>(page, 'GET', '/api/v1/plans');
    const plan = items.find((candidate) => candidate.name === 'Monthly');
    if (!plan) {
      throw new Error('The seeded gym has no Monthly plan. Run pnpm --filter db reset.');
    }
    await api(page, 'POST', '/api/v1/payments', {
      memberId: member.id,
      planId: plan.id,
      amountFeninga: plan.priceFeninga,
      method: 'cash',
      idempotencyKey: randomUUID(),
    });
  }
  return { member, card };
}

async function openDesk(page: Page, locale: Locale) {
  await page.goto('/reception');
  const scanField = page.getByLabel(t(locale, 'checkin.scanLabel'));
  const setUp = page.getByRole('button', { name: t(locale, 'checkin.pairing.submit') });
  await expect(scanField.or(setUp)).toBeVisible();
  if (await setUp.isVisible()) {
    await expectNoA11yViolations(page);
    await setUp.click();
  }
  await expect(scanField).toBeFocused();
  return scanField;
}

for (const locale of LOCALES) {
  test(`sets up the desk, admits a paid member and lets a pending one in (${locale})`, async ({
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'phone', 'Reception runs on a desk PC.');
    await useLocale(context, locale);
    const paid = await memberWithCard(page, true);
    const pending = await memberWithCard(page, false);

    await openDesk(page, locale);
    await page.keyboard.type(paid.card);
    await page.keyboard.press('Enter');

    const admitted = page.getByRole('region', { name: t(locale, 'checkin.results.ok') });
    await expect(admitted).toContainText(paid.member.name);
    await expect(admitted).toContainText(t(locale, 'statuses.active'));
    await expect(page.getByRole('region', { name: t(locale, 'checkin.recent') })).toContainText(
      paid.member.name,
    );
    await expectNoA11yViolations(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight),
    ).toBe(true);

    await page.keyboard.type(pending.card);
    await page.keyboard.press('Enter');
    const pendingCard = page.getByRole('region', { name: t(locale, 'checkin.results.pending') });
    await expect(pendingCard).toContainText(t(locale, 'checkin.reasons.member_pending'));
    await pendingCard.getByRole('button', { name: t(locale, 'checkin.letIn') }).click();

    const dialog = page.getByRole('dialog');
    await expectNoA11yViolations(page);
    await dialog.getByLabel(t(locale, 'checkin.override.reason')).fill('E2E wrong person');
    await dialog.getByRole('button', { name: t(locale, 'checkin.override.confirm') }).focus();
    await page.keyboard.type(paid.card, { delay: 5 });
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole('region', { name: t(locale, 'checkin.results.repeat') }),
    ).toContainText(paid.member.name);

    await page.keyboard.type(pending.card);
    await page.keyboard.press('Enter');
    await page
      .getByRole('region', { name: t(locale, 'checkin.results.pending') })
      .getByRole('button', { name: t(locale, 'checkin.letIn') })
      .click();
    await dialog.getByLabel(t(locale, 'checkin.override.reason')).fill('E2E first visit');
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight),
    ).toBe(true);
    await dialog.getByRole('button', { name: t(locale, 'checkin.override.confirm') }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('region', { name: t(locale, 'checkin.results.ok') })).toContainText(
      t(locale, 'checkin.reasons.staff_override'),
    );
    await expect(page.getByLabel(t(locale, 'checkin.scanLabel'))).toBeFocused();
  });
}
