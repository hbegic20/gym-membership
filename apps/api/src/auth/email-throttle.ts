const MAX_TRACKED_KEYS = 50_000;
const PRUNE_EVERY_CALLS = 1_000;

export class SlidingWindowLimit {
  private readonly hits = new Map<string, number[]>();
  private calls = 0;

  constructor(
    private readonly maxPerWindow: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  canTake(key: string): boolean {
    return this.recent(key).length < this.maxPerWindow;
  }

  take(key: string): void {
    const recent = this.recent(key);
    recent.push(this.now());
    this.hits.delete(key);
    this.hits.set(key, recent);
    this.calls += 1;
    if (this.calls % PRUNE_EVERY_CALLS === 0) {
      this.forgetExpired();
    }
    if (this.hits.size > MAX_TRACKED_KEYS) {
      this.evictOldest();
    }
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    return (this.hits.get(key) ?? []).filter((at) => at > cutoff);
  }

  private forgetExpired(): void {
    const cutoff = this.now() - this.windowMs;
    for (const [key, times] of this.hits) {
      if (times.every((at) => at <= cutoff)) {
        this.hits.delete(key);
      }
    }
  }

  private evictOldest(): void {
    const target = Math.floor(MAX_TRACKED_KEYS * 0.9);
    for (const key of this.hits.keys()) {
      if (this.hits.size <= target) {
        return;
      }
      this.hits.delete(key);
    }
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class CodeRequestLimits {
  private readonly perEmail: SlidingWindowLimit;
  private readonly perEmailAndClient: SlidingWindowLimit;

  constructor(
    codesPerEmail: number,
    codesPerEmailAndClient: number,
    windowMs: number,
    now: () => number = Date.now,
  ) {
    this.perEmail = new SlidingWindowLimit(codesPerEmail, windowMs, now);
    this.perEmailAndClient = new SlidingWindowLimit(codesPerEmailAndClient, windowMs, now);
  }

  allow(email: string, clientIp: string): boolean {
    const emailKey = normalizeEmail(email);
    const pairKey = `${emailKey}|${clientIp}`;
    if (!this.perEmail.canTake(emailKey) || !this.perEmailAndClient.canTake(pairKey)) {
      return false;
    }
    this.perEmail.take(emailKey);
    this.perEmailAndClient.take(pairKey);
    return true;
  }
}
