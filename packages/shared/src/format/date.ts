import { toCalendarDay, toClockTime, type DateInput } from '../calendar';
import type { Locale } from '../locale';
import { LOCALE_FORMATS } from './locale-formats';

export function formatDate(value: DateInput, locale: Locale): string {
  return LOCALE_FORMATS[locale].date(toCalendarDay(value));
}

export function formatShortDate(value: DateInput, locale: Locale): string {
  return LOCALE_FORMATS[locale].shortDate(toCalendarDay(value));
}

export function formatTime(value: DateInput): string {
  const { hour, minute } = toClockTime(value);
  return `${hour}:${minute}`;
}
