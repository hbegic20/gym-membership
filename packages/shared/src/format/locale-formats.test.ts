import { describe, expect, it } from 'vitest';
import { LOCALES } from '../locale';
import { formatDate, formatShortDate } from './date';
import { formatMoney } from './money';

describe.each(LOCALES)('every supported locale has formats: %s', (locale) => {
  it('formats money with the KM currency and the amount', () => {
    expect(formatMoney(745005, locale)).toMatch(/KM/);
    expect(formatMoney(745005, locale)).toMatch(/7.450.05/);
  });

  it('formats a date with its day, month and year', () => {
    const formatted = formatDate('2026-09-05', locale);
    expect(formatted).toContain('5');
    expect(formatted).toContain('2026');
  });

  it('formats a short date without the year', () => {
    expect(formatShortDate('2026-09-05', locale)).not.toContain('2026');
  });
});
