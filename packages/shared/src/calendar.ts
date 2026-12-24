import { DISPLAY_TIME_ZONE } from './locale';

export type DateInput = Date | string;

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

export interface ClockTime {
  hour: string;
  minute: string;
}

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const EXPLICIT_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const MS_PER_DAY = 86_400_000;

const displayClock = new Intl.DateTimeFormat('en-US', {
  timeZone: DISPLAY_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function isCalendarDate(value: string): boolean {
  try {
    return parseCalendarDate(value) !== null;
  } catch {
    return false;
  }
}

export function toCalendarDay(value: DateInput): CalendarDay {
  const calendarDay = typeof value === 'string' ? parseCalendarDate(value) : null;
  if (calendarDay) {
    return calendarDay;
  }
  const parts = displayClock.formatToParts(toInstant(value));
  return {
    year: Number(readPart(parts, 'year')),
    month: Number(readPart(parts, 'month')),
    day: Number(readPart(parts, 'day')),
  };
}

export function toCalendarDate(value: DateInput): string {
  const { year, month, day } = toCalendarDay(value);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function calendarToday(now: Date = new Date()): string {
  return toCalendarDate(now);
}

export function addDays(calendarDate: string, days: number): string {
  if (!Number.isSafeInteger(days)) {
    throw new RangeError(`Days must be a whole number, got ${days}`);
  }
  return toCalendarDate(
    new Date(toUtcMidnight(calendarDate) + days * MS_PER_DAY).toISOString().slice(0, 10),
  );
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMidnight(to) - toUtcMidnight(from)) / MS_PER_DAY);
}

export function toClockTime(value: DateInput): ClockTime {
  if (typeof value === 'string' && CALENDAR_DATE.test(value)) {
    throw new RangeError(`A calendar date has no time: ${value}`);
  }
  const parts = displayClock.formatToParts(toInstant(value));
  return { hour: readPart(parts, 'hour'), minute: readPart(parts, 'minute') };
}

function toUtcMidnight(calendarDate: string): number {
  const day = parseCalendarDate(calendarDate);
  if (!day) {
    throw new RangeError(`Expected a calendar date like 2026-12-22, got ${calendarDate}`);
  }
  return Date.UTC(day.year, day.month - 1, day.day);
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
  if (typeof value === 'string' && !EXPLICIT_OFFSET.test(value)) {
    throw new RangeError(`A timestamp needs Z or an offset, got ${value}`);
  }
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
