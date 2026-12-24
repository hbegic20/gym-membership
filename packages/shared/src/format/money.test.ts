import { describe, expect, it } from 'vitest';
import { formatMoney } from './money';

const NBSP = ' ';

describe('formatMoney', () => {
  it.each([
    [5000, `50,00${NBSP}KM`],
    [745000, `7.450,00${NBSP}KM`],
    [123456789, `1.234.567,89${NBSP}KM`],
    [100000000, `1.000.000,00${NBSP}KM`],
    [100, `1,00${NBSP}KM`],
    [99, `0,99${NBSP}KM`],
    [5, `0,05${NBSP}KM`],
    [0, `0,00${NBSP}KM`],
  ])('formats %i feninga in bs as %s', (amount, expected) => {
    expect(formatMoney(amount, 'bs')).toBe(expected);
  });

  it.each([
    [5000, `KM${NBSP}50.00`],
    [745000, `KM${NBSP}7,450.00`],
    [123456789, `KM${NBSP}1,234,567.89`],
    [5, `KM${NBSP}0.05`],
    [0, `KM${NBSP}0.00`],
  ])('formats %i feninga in en as %s', (amount, expected) => {
    expect(formatMoney(amount, 'en')).toBe(expected);
  });

  it('never shows the ISO code BAM', () => {
    expect(formatMoney(745000, 'en')).not.toContain('BAM');
    expect(formatMoney(745000, 'bs')).not.toContain('BAM');
  });

  it.each([
    ['bs', -5000, `-50,00${NBSP}KM`],
    ['en', -5000, `-KM${NBSP}50.00`],
    ['bs', -745005, `-7.450,05${NBSP}KM`],
  ] as const)('formats a negative amount (storno) in %s: %i as %s', (locale, amount, expected) => {
    expect(formatMoney(amount, locale)).toBe(expected);
  });

  it('formats negative zero without a sign', () => {
    expect(formatMoney(-0, 'bs')).toBe(`0,00${NBSP}KM`);
  });

  it.each([
    ['bs', 5000, `50${NBSP}KM`],
    ['en', 5000, `KM${NBSP}50`],
    ['bs', 745000, `7.450${NBSP}KM`],
    ['bs', 0, `0${NBSP}KM`],
  ] as const)(
    'drops the decimals with { whole: true } in %s: %i as %s',
    (locale, amount, expected) => {
      expect(formatMoney(amount, locale, { whole: true })).toBe(expected);
    },
  );

  it.each([
    ['bs', 5050, `50,50${NBSP}KM`],
    ['en', 5050, `KM${NBSP}50.50`],
  ] as const)(
    'keeps the decimals with { whole: true } when %s amount %i is not whole',
    (locale, amount, expected) => {
      expect(formatMoney(amount, locale, { whole: true })).toBe(expected);
    },
  );

  it.each([50.5, 0.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53])(
    'throws a RangeError for %s',
    (amount) => {
      expect(() => formatMoney(amount, 'bs')).toThrow(RangeError);
    },
  );
});
