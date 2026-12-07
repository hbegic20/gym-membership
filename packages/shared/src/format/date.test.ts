import { describe, it } from 'vitest';

describe('formatDate', () => {
  it.todo('formats 2026-12-01T10:00:00Z as "1. 12. 2026." in bs and "1 Dec 2026" in en');
  it.todo('accepts both an ISO string and a Date');
  it.todo('shows the Sarajevo day, not the UTC day (2026-03-28T23:30:00Z is 29 March)');
  it.todo('handles the summer-time switch (last Sunday of March and October)');
  it.todo('throws a RangeError for an invalid date string');
});

describe('formatShortDate', () => {
  it.todo('formats 2026-12-22 as "22. 12." in bs and "22 Dec" in en');
});

describe('formatTime', () => {
  it.todo('formats 17:12 UTC in December as "18:12" in both languages');
  it.todo('formats 16:12 UTC in July as "18:12" (summer time is UTC+2)');
  it.todo('uses 24-hour time in en too, never "6:12 PM"');
  it.todo('pads hours and minutes ("08:05")');
});
