import { describe, expect, it } from 'vitest';
import { formatMoney } from './money';

const NBSP = '\u00a0';

describe('formatMoney', () => {
  it.each([[5000, 'bs', `50,00${NBSP}KM`]] as const)(
    'formats %i feninga in %s as %s',
    (amount, locale, expected) => {
      expect(formatMoney(amount, locale)).toBe(expected);
    },
  );

  it.todo('formats thousands and large amounts in bs (745000, 123456789)');
  it.todo('formats 0 and amounts under 1 KM in bs (0, 5, 99)');
  it.todo('formats the same amounts in en as "KM 7,450.00", never "BAM"');
  it.todo('formats negative amounts (storno) in bs and en');
  it.todo('drops ",00" with { whole: true } in bs ("50 KM") and en ("KM 50")');
  it.todo('keeps the decimals with { whole: true } when the amount is not whole (5050)');
  it.todo('throws a RangeError for a non-integer amount (50.5)');
  it.todo('throws a RangeError for NaN and Infinity');
});
