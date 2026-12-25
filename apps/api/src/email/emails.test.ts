import { LOCALES } from '@gym/shared';
import { describe, expect, it } from 'vitest';
import { EMAIL_TEMPLATES, signInCodeEmail } from './emails';

function keysOf(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('email templates', () => {
  it('have the same keys in every locale', () => {
    const [first, ...rest] = LOCALES.map((locale) => keysOf(EMAIL_TEMPLATES[locale]).sort());
    for (const keys of rest) {
      expect(keys).toEqual(first);
    }
  });

  it.each(LOCALES)('fill the code and the minutes in %s', (locale) => {
    const email = signInCodeEmail('ana@example.com', locale, '482913', 10);

    expect(email.to).toBe('ana@example.com');
    expect(email.text).toContain('482913');
    expect(email.text).toContain('10');
    expect(email.text).not.toMatch(/\{\w+\}/);
  });

  it.each(LOCALES)(
    'keep the code out of the subject in %s, which shows on lock screens',
    (locale) => {
      expect(signInCodeEmail('ana@example.com', locale, '482913', 10).subject).not.toContain(
        '482913',
      );
    },
  );

  it('writes the email in the recipient language', () => {
    expect(signInCodeEmail('a@example.com', 'bs', '1', 10).subject).not.toBe(
      signInCodeEmail('a@example.com', 'en', '1', 10).subject,
    );
  });
});
