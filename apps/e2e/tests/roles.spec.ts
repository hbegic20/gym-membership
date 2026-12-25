import { expect, test } from '@playwright/test';
import { receptionState } from '../support/session';

test('sends signed-out visitors to the login', async ({ page }) => {
  await page.goto('/admin/members');

  await expect(page).toHaveURL(/\/login$/);
});

test.describe('reception', () => {
  test.use({ storageState: receptionState });

  test('stays out of the owner area', async ({ page }) => {
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/reception$/);

    await page.goto('/admin/members');
    await expect(page).toHaveURL(/\/reception$/);
  });
});
