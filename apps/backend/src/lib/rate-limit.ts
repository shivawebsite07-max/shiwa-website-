/**
 * Counts requests per visitor in one-minute windows. Kept in memory: the shop runs on one server (docs/adr/0002),
 * and Cloudflare limits real floods before they arrive.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>()

  constructor(
    private readonly perMinute: number,
    private readonly maxVisitors = 50_000,
  ) {}

  /** Seconds to wait, or 0 when the request may go on. */
  hit(visitor: string, now = Date.now()): number {
    const current = this.windows.get(visitor)
    if (!current || now - current.start >= 60_000) {
      if (this.windows.size >= this.maxVisitors) this.forgetOld(now)
      this.windows.set(visitor, { start: now, count: 1 })
      return 0
    }
    current.count++
    return current.count > this.perMinute ? Math.ceil((current.start + 60_000 - now) / 1000) : 0
  }

  private forgetOld(now: number): void {
    for (const [visitor, window] of this.windows) {
      if (now - window.start >= 60_000) this.windows.delete(visitor)
    }
    // Still full: someone is sending from very many addresses, so start counting afresh
    if (this.windows.size >= this.maxVisitors) this.windows.clear()
  }
}
