import { describe, expect, it } from 'vitest';
import { formatMemberNumber } from './member-number';

describe('formatMemberNumber', () => {
  it.each([
    [7, 'MBR-0007'],
    [412, 'MBR-0412'],
    [9999, 'MBR-9999'],
    [12345, 'MBR-12345'],
  ])('shows %i as %s', (memberNumber, shown) => {
    expect(formatMemberNumber(memberNumber)).toBe(shown);
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses %d', (memberNumber) => {
    expect(() => formatMemberNumber(memberNumber)).toThrow(RangeError);
  });
});
