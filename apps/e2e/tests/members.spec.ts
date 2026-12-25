import { formatMemberNumber } from '@gym/shared';
import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from '../support/a11y';
import { escapeRegExp, LOCALES, t, useLocale } from '../support/i18n';
import { uniqueMemberName } from '../support/members';
import { ownerState } from '../support/session';

test.use({ storageState: ownerState });

for (const locale of LOCALES) {
  test(`adds, finds and opens a member (${locale})`, async ({ page, context }) => {
    await useLocale(context, locale);
    const name = uniqueMemberName();
    await page.goto('/admin/members');
    await expect(page.getByRole('heading', { name: t(locale, 'members.title') })).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole('button', { name: t(locale, 'members.add') }).click();
    const dialog = page.getByRole('dialog', { name: t(locale, 'members.addDialog.title') });
    await expectNoA11yViolations(page);
    await dialog.getByLabel(t(locale, 'members.addDialog.name')).fill(name);
    await dialog.getByRole('button', { name: t(locale, 'members.addDialog.submit') }).click();
    await expect(dialog).toBeHidden();

    const added = page.getByRole('status').filter({ hasText: name });
    await expect(added).toBeVisible();
    const number = /MBR-\d+/.exec((await added.textContent()) ?? '')?.[0] ?? '';
    expect(number).toMatch(/^MBR-\d{4,}$/);

    const memberLink = page.getByRole('link', { name: new RegExp(escapeRegExp(name)) }).first();
    for (const query of [name, number]) {
      await page.getByLabel(t(locale, 'members.search')).fill(query);
      await expect(page).toHaveURL(
        new RegExp(`q=${encodeURIComponent(query).replace(/%20/g, '\\+')}`),
      );
      await expect(memberLink).toBeVisible();
    }
    await page.getByRole('button', { name: t(locale, 'statuses.pending') }).click();
    await expect(memberLink).toBeVisible();

    await memberLink.click();
    await expect(page).toHaveURL(/\/admin\/members\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.getByText(number)).toBeVisible();
    expect(number).toBe(formatMemberNumber(Number(number.slice(4))));
  });
}
