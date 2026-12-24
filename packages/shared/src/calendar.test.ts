import { describe, expect, it } from 'vitest';
import { addDays, calendarToday, daysBetween, isCalendarDate, toCalendarDate } from './calendar';

describe('calendarToday', () => {
  it.each([
    ['2026-12-24T10:00:00Z', '2026-12-24'],
    ['2026-12-31T22:59:00Z', '2026-12-31'],
    ['2026-12-31T23:00:00Z', '2027-01-01'],
    ['2026-07-31T21:59:00Z', '2026-07-31'],
    ['2026-07-31T22:00:00Z', '2026-08-01'],
  ])('at %s is %s in Sarajevo', (instant, expected) => {
    expect(calendarToday(new Date(instant))).toBe(expected);
  });
});

describe('toCalendarDate', () => {
  it('keeps a calendar date as it is', () => {
    expect(toCalendarDate('2026-02-05')).toBe('2026-02-05');
  });

  it('turns an instant into the Sarajevo calendar date', () => {
    expect(toCalendarDate('2026-03-28T23:30:00Z')).toBe('2026-03-29');
  });
});

describe('addDays', () => {
  it.each([
    ['2026-12-24', 1, '2026-12-25'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-03-28', 2, '2026-03-30'],
    ['2026-10-24', 2, '2026-10-26'],
    ['2026-12-01', 29, '2026-12-30'],
    ['2026-12-24', 0, '2026-12-24'],
  ])('%s plus %i days is %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });

  it.each([1.5, Number.NaN])('rejects %s days', (days) => {
    expect(() => addDays('2026-12-24', days)).toThrow(RangeError);
  });

  it('rejects an instant instead of a calendar date', () => {
    expect(() => addDays('2026-12-24T10:00:00Z', 1)).toThrow(RangeError);
  });
});

describe('daysBetween', () => {
  it.each([
    ['2026-12-24', '2026-12-31', 7],
    ['2026-12-31', '2026-12-24', -7],
    ['2026-03-28', '2026-03-30', 2],
    ['2026-01-01', '2027-01-01', 365],
    ['2028-01-01', '2029-01-01', 366],
  ])('from %s to %s is %i days', (from, to, expected) => {
    expect(daysBetween(from, to)).toBe(expected);
  });
});

describe('isCalendarDate', () => {
  it.each([
    ['2026-12-24', true],
    ['2026-12-24T10:00:00Z', false],
    ['24.12.2026', false],
    ['2026-02-30', false],
    ['2026-13-01', false],
    ['2028-02-29', true],
  ])('%s is %s', (value, expected) => {
    expect(isCalendarDate(value)).toBe(expected);
  });
});

describe('timestamps without a time zone', () => {
  it.each(['2026-12-24T10:00', '2026-12-24T10:00:00', '2026-12-24 10:00'])(
    'rejects %s instead of guessing the server time zone',
    (value) => {
      expect(() => toCalendarDate(value)).toThrow(RangeError);
    },
  );

  it.each(['2026-12-24T10:00:00Z', '2026-12-24T10:00:00+01:00', '2026-12-24T10:00:00.123-0500'])(
    'accepts %s',
    (value) => {
      expect(toCalendarDate(value)).toMatch(/^2026-12-2[45]$/);
    },
  );
});
