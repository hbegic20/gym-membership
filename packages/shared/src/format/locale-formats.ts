import type { Locale } from '../locale';

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

export interface LocaleFormat {
  money: {
    groupSeparator: string;
    decimalSeparator: string;
    currencyPosition: 'before' | 'after';
  };
  date: (day: CalendarDay) => string;
  shortDate: (day: CalendarDay) => string;
}

const ENGLISH_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function monthName(names: readonly string[], month: number): string {
  const name = names[month - 1];
  if (!name) {
    throw new RangeError(`Month out of range: ${month}`);
  }
  return name;
}

export const LOCALE_FORMATS: Record<Locale, LocaleFormat> = {
  bs: {
    money: { groupSeparator: '.', decimalSeparator: ',', currencyPosition: 'after' },
    date: ({ year, month, day }) => `${day}. ${month}. ${year}.`,
    shortDate: ({ month, day }) => `${day}. ${month}.`,
  },
  en: {
    money: { groupSeparator: ',', decimalSeparator: '.', currencyPosition: 'before' },
    date: ({ year, month, day }) => `${day} ${monthName(ENGLISH_MONTHS, month)} ${year}`,
    shortDate: ({ month, day }) => `${day} ${monthName(ENGLISH_MONTHS, month)}`,
  },
};
