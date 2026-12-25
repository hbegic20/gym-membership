import { test as setup } from '@playwright/test';
import { LOCALES } from '../support/i18n';
import {
  OWNER_EMAIL,
  ownerState,
  RECEPTION_EMAIL,
  receptionState,
  signIn,
} from '../support/session';

const [locale] = LOCALES;

setup('sign in the owner', async ({ page }) => {
  await signIn(page, locale, OWNER_EMAIL);
  await page.context().storageState({ path: ownerState });
});

setup('sign in reception', async ({ page }) => {
  await signIn(page, locale, RECEPTION_EMAIL);
  await page.context().storageState({ path: receptionState });
});
