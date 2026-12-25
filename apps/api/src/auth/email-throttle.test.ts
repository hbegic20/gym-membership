import { describe, expect, it } from 'vitest';
import { CodeRequestLimits, SlidingWindowLimit } from './email-throttle';

describe('SlidingWindowLimit', () => {
  it('allows a key up to the limit, then again once the window has passed', () => {
    let now = 0;
    const limit = new SlidingWindowLimit(2, 60_000, () => now);
    const tryTake = () => {
      const allowed = limit.canTake('k');
      if (allowed) limit.take('k');
      return allowed;
    };

    expect([tryTake(), tryTake(), tryTake()]).toEqual([true, true, false]);
    now = 60_001;
    expect(tryTake()).toBe(true);
  });

  it('stays bounded when many keys are used', () => {
    const limit = new SlidingWindowLimit(1, 60_000, () => 0);
    for (let index = 0; index < 60_000; index += 1) {
      limit.take(`key-${index}`);
    }

    expect(limit.canTake('key-0')).toBe(true);
    expect(limit.canTake('key-59999')).toBe(false);
  });
});

describe('CodeRequestLimits', () => {
  it('limits one client to a few codes for an email, so it cannot use up the whole quota', () => {
    const limits = new CodeRequestLimits(10, 3, 3_600_000, () => 0);

    const fromAttacker = [1, 2, 3, 4].map(() => limits.allow('ana@example.com', '198.51.100.1'));
    const fromOwner = limits.allow('ana@example.com', '203.0.113.7');

    expect(fromAttacker).toEqual([true, true, true, false]);
    expect(fromOwner).toBe(true);
  });

  it('caps an email overall, whatever the client', () => {
    const limits = new CodeRequestLimits(2, 3, 3_600_000, () => 0);

    const results = ['10.0.0.1', '10.0.0.2', '10.0.0.3'].map((ip) =>
      limits.allow('ana@example.com', ip),
    );

    expect(results).toEqual([true, true, false]);
  });

  it('treats the same address in any case or spacing as one', () => {
    const limits = new CodeRequestLimits(1, 1, 3_600_000, () => 0);

    expect(limits.allow('ana@example.com', '10.0.0.1')).toBe(true);
    expect(limits.allow('  ANA@Example.com ', '10.0.0.2')).toBe(false);
  });

  it('does not use up the overall quota when the per-client limit refuses', () => {
    const limits = new CodeRequestLimits(2, 1, 3_600_000, () => 0);

    limits.allow('ana@example.com', '10.0.0.1');
    limits.allow('ana@example.com', '10.0.0.1');

    expect(limits.allow('ana@example.com', '10.0.0.2')).toBe(true);
  });
});
