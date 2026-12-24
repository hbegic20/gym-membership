import { DISPLAY_TIME_ZONE, type Locale } from '../locale';

export type DateInput = Date | string;

interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const EN_MONTHS = [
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

const sarajevoClock = new Intl.DateTimeFormat('en-US', {
  timeZone: DISPLAY_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatDate(value: DateInput, locale: Locale): string {
  const { year, month, day } = toCalendarDay(value);
  return locale === 'bs' ? `${day}. ${month}. ${year}.` : `${day} ${monthName(month)} ${year}`;
}

export function formatShortDate(value: DateInput, locale: Locale): string {
  const { month, day } = toCalendarDay(value);
  return locale === 'bs' ? `${day}. ${month}.` : `${day} ${monthName(month)}`;
}

export function formatTime(value: DateInput): string {
  if (typeof value === 'string' && CALENDAR_DATE.test(value)) {
    throw new RangeError(`A calendar date has no time: ${value}`);
  }
  const parts = sarajevoClock.formatToParts(toInstant(value));
  return `${readPart(parts, 'hour')}:${readPart(parts, 'minute')}`;
}

function toCalendarDay(value: DateInput): CalendarDay {
  const calendarDate = typeof value === 'string' ? parseCalendarDate(value) : null;
  if (calendarDate) {
    return calendarDate;
  }
  const parts = sarajevoClock.formatToParts(toInstant(value));
  return {
    year: Number(readPart(parts, 'year')),
    month: Number(readPart(parts, 'month')),
    day: Number(readPart(parts, 'day')),
  };
}

function parseCalendarDate(value: string): CalendarDay | null {
  const match = CALENDAR_DATE.exec(value);
  if (!match) {
    return null;
  }
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const check = new Date(Date.UTC(year, month - 1, day));
  const exists =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day;
  if (!exists) {
    throw new RangeError(`Invalid calendar date: ${value}`);
  }
  return { year, month, day };
}

function toInstant(value: DateInput): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid date: ${String(value)}`);
  }
  return date;
}

function readPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  const part = parts.find((candidate) => candidate.type === type);
  if (!part) {
    throw new Error(`Formatted date has no ${type}`);
  }
  return part.value;
}

function monthName(month: number): string {
  const name = EN_MONTHS[month - 1];
  if (!name) {
    throw new RangeError(`Month out of range: ${month}`);
  }
  return name;
}
