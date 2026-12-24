import { describe, expect, it } from 'vitest';
import { formatDate, formatShortDate, formatTime } from './date';

describe('formatDate', () => {
  it.each([
    ['bs', '1. 12. 2026.'],
    ['en', '1 Dec 2026'],
  ] as const)('formats 2026-12-01T10:00:00Z in %s as %s', (locale, expected) => {
    expect(formatDate('2026-12-01T10:00:00Z', locale)).toBe(expected);
  });

  it('accepts a Date as well as an ISO string', () => {
    expect(formatDate(new Date('2026-12-01T10:00:00Z'), 'bs')).toBe('1. 12. 2026.');
  });

  it.each([
    ['2026-03-28T23:30:00Z', '29. 3. 2026.'],
    ['2026-07-31T22:30:00Z', '1. 8. 2026.'],
    ['2026-12-31T23:30:00Z', '1. 1. 2027.'],
    ['2026-12-31T22:59:00Z', '31. 12. 2026.'],
  ])('shows the Sarajevo day, not the UTC day: %s is %s', (instant, expected) => {
    expect(formatDate(instant, 'bs')).toBe(expected);
  });

  it.each([
    ['2026-03-29T00:30:00Z', '29. 3. 2026.'],
    ['2026-10-24T22:30:00Z', '25. 10. 2026.'],
  ])('keeps the right day around the summer-time switch: %s is %s', (instant, expected) => {
    expect(formatDate(instant, 'bs')).toBe(expected);
  });

  it.each([
    ['bs', '2026-12-22', '22. 12. 2026.'],
    ['en', '2026-12-22', '22 Dec 2026'],
    ['bs', '2028-02-29', '29. 2. 2028.'],
  ] as const)(
    'formats a calendar date in %s without shifting it: %s as %s',
    (locale, date, expected) => {
      expect(formatDate(date, locale)).toBe(expected);
    },
  );

  it.each(['not a date', '', '2026-02-30', '2026-13-01', '2027-02-29'])(
    'throws a RangeError for the invalid date "%s"',
    (value) => {
      expect(() => formatDate(value, 'bs')).toThrow(RangeError);
    },
  );

  it('throws a RangeError for an invalid Date object', () => {
    expect(() => formatDate(new Date('nope'), 'en')).toThrow(RangeError);
  });
});

describe('formatShortDate', () => {
  it.each([
    ['bs', '2026-12-22', '22. 12.'],
    ['en', '2026-12-22', '22 Dec'],
    ['en', '2026-09-05', '5 Sep'],
    ['bs', '2026-12-31T23:30:00Z', '1. 1.'],
  ] as const)('formats %s %s as %s', (locale, value, expected) => {
    expect(formatShortDate(value, locale)).toBe(expected);
  });
});

describe('formatTime', () => {
  it.each([
    ['2026-12-01T17:12:00Z', '18:12'],
    ['2026-07-01T16:12:00Z', '18:12'],
    ['2026-12-01T07:05:00Z', '08:05'],
    ['2026-12-01T23:00:00Z', '00:00'],
    ['2026-12-01T22:59:00Z', '23:59'],
  ])('formats %s as %s in Sarajevo time, 24-hour', (instant, expected) => {
    expect(formatTime(instant)).toBe(expected);
  });

  it.each([
    ['2026-03-29T00:59:00Z', '01:59'],
    ['2026-03-29T01:00:00Z', '03:00'],
    ['2026-10-25T00:59:00Z', '02:59'],
    ['2026-10-25T01:00:00Z', '02:00'],
  ])('follows the summer-time switch: %s is %s', (instant, expected) => {
    expect(formatTime(instant)).toBe(expected);
  });

  it('accepts a Date', () => {
    expect(formatTime(new Date('2026-12-01T17:12:00Z'))).toBe('18:12');
  });

  it('throws a RangeError for a calendar date, which has no time', () => {
    expect(() => formatTime('2026-12-22')).toThrow(RangeError);
  });
});
