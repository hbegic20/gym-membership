import type { Locale } from '../locale';
import { LOCALE_FORMATS } from './locale-formats';

const NBSP = ' ';
const CURRENCY = 'KM';
const FENINGA_PER_MARK = 100;

export interface FormatMoneyOptions {
  whole?: boolean;
}

export function formatMoney(
  feninga: number,
  locale: Locale,
  options: FormatMoneyOptions = {},
): string {
  if (!Number.isSafeInteger(feninga)) {
    throw new RangeError(`Money must be a whole number of feninga, got ${feninga}`);
  }

  const { groupSeparator, decimalSeparator, currencyPosition } = LOCALE_FORMATS[locale].money;
  const absolute = Math.abs(feninga);
  const marks = groupThousands(Math.floor(absolute / FENINGA_PER_MARK), groupSeparator);
  const remainder = absolute % FENINGA_PER_MARK;
  const amount =
    options.whole && remainder === 0
      ? marks
      : `${marks}${decimalSeparator}${String(remainder).padStart(2, '0')}`;
  const sign = feninga < 0 ? '-' : '';

  return currencyPosition === 'after'
    ? `${sign}${amount}${NBSP}${CURRENCY}`
    : `${sign}${CURRENCY}${NBSP}${amount}`;
}

function groupThousands(value: number, separator: string): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}
