import type { Locale } from '../locale';

const NBSP = ' ';
const CURRENCY = 'KM';
const FENINGA_PER_MARK = 100;

const SEPARATORS: Record<Locale, { group: string; decimal: string }> = {
  bs: { group: '.', decimal: ',' },
  en: { group: ',', decimal: '.' },
};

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

  const { group, decimal } = SEPARATORS[locale];
  const absolute = Math.abs(feninga);
  const marks = groupThousands(Math.floor(absolute / FENINGA_PER_MARK), group);
  const remainder = absolute % FENINGA_PER_MARK;
  const amount =
    options.whole && remainder === 0
      ? marks
      : `${marks}${decimal}${String(remainder).padStart(2, '0')}`;
  const sign = feninga < 0 ? '-' : '';

  return locale === 'bs'
    ? `${sign}${amount}${NBSP}${CURRENCY}`
    : `${sign}${CURRENCY}${NBSP}${amount}`;
}

function groupThousands(value: number, separator: string): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}
