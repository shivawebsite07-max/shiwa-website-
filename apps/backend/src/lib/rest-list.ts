/**
 * For jobs that go through a list every minute, the oldest first: what failed again and again rests longer and longer, so it can't keep the others
 * waiting. Only in memory: after a restart everything is tried at once.
 */
export class RestList {
  private readonly failed = new Map<string, { tries: number; until: number }>()

  /** The first two failures may be over a minute later. Then 1, 2, 4 … minutes of rest, at most an hour */
  failedAgain(id: string, now = Date.now()): void {
    const tries = (this.failed.get(id)?.tries ?? 0) + 1
    const minutes = tries < 3 ? 0 : Math.min(60, 2 ** (tries - 3))
    this.failed.set(id, { tries, until: now + minutes * 60_000 })
  }

  done(id: string): void {
    this.failed.delete(id)
  }

  /** Not to be tried now */
  resting(now = Date.now()): string[] {
    return [...this.failed].filter(([, { until }]) => until > now).map(([id]) => id)
  }
}
