import { DEFAULT_LOCALE } from '@gym/shared';
import { describe, expect, it } from 'vitest';
import { pickLocale } from './locale';

describe('pickLocale', () => {
  it.each([
    ['the saved choice wins over the browser', 'en', 'bs-BA,bs;q=0.9', 'en'],
    ['an unknown saved value is ignored', 'de', 'en-GB,en;q=0.8', 'en'],
    ['the browser language when nothing is saved', undefined, 'en-US,en;q=0.9', 'en'],
    ['the highest quality supported language', undefined, 'de;q=1,en;q=0.5,bs;q=0.8', 'bs'],
    ['a refused language is skipped', undefined, 'en;q=0,bs;q=0.1', 'bs'],
    ['the default for unsupported languages', undefined, 'de-DE,fr;q=0.9', DEFAULT_LOCALE],
    ['the default with no header at all', undefined, null, DEFAULT_LOCALE],
    ['the default for a broken header', undefined, ';;,q=,', DEFAULT_LOCALE],
  ])('%s', (_case, cookie, acceptLanguage, expected) => {
    expect(pickLocale({ cookie, acceptLanguage })).toBe(expected);
  });
});
