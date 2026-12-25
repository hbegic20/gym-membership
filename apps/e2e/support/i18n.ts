import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LOCALES, type Locale } from '@gym/shared';
import type { BrowserContext } from '@playwright/test';
import { WEB_URL } from './urls';

type Messages = { [key: string]: string | Messages };

const MESSAGES_DIR = fileURLToPath(new URL('../../web/messages/', import.meta.url));

const messages = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    JSON.parse(readFileSync(`${MESSAGES_DIR}${locale}.json`, 'utf8')) as Messages,
  ]),
) as Record<Locale, Messages>;

export { LOCALES, type Locale };

export function t(locale: Locale, key: string, values: Record<string, string> = {}): string {
  const text = key
    .split('.')
    .reduce<string | Messages | undefined>(
      (node, part) => (typeof node === 'object' ? node[part] : undefined),
      messages[locale],
    );
  if (typeof text !== 'string') {
    throw new Error(`No ${locale} message for ${key}`);
  }
  return text.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

export async function useLocale(context: BrowserContext, locale: Locale): Promise<void> {
  await context.addCookies([{ name: 'NEXT_LOCALE', value: locale, url: WEB_URL }]);
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
