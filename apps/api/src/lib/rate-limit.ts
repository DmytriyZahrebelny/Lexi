import type { Context, Env, MiddlewareHandler } from "hono";

type Window = { count: number; resetAt: number };

type RateLimitOptions<E extends Env> = {
  // Identifies the limit in the stored keys, so two limits on the same client don't share a counter.
  name: string;
  limit: number;
  windowMs: number;
  key: (c: Context<E>) => string | Promise<string>;
};

// Counters live in this process (one API instance — see "Production" in CLAUDE.md); they reset on restart.
const windows = new Map<string, Window>();
let nextSweepAt = 0;

function sweepExpired(now: number) {
  if (now < nextSweepAt) {
    return;
  }
  for (const [key, window] of windows) {
    if (window.resetAt <= now) {
      windows.delete(key);
    }
  }
  nextSweepAt = now + 60_000;
}

/** Fixed-window limit: at most `limit` requests per `windowMs` for each key, then 429 with Retry-After. */
export function rateLimit<E extends Env = Env>({ name, limit, windowMs, key }: RateLimitOptions<E>): MiddlewareHandler<E> {
  return async (c, next) => {
    const now = Date.now();
    sweepExpired(now);

    const id = `${name}:${await key(c)}`;
    let window = windows.get(id);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + windowMs };
      windows.set(id, window);
    }
    window.count += 1;

    if (window.count > limit) {
      const retryAfterSeconds = Math.ceil((window.resetAt - now) / 1000);
      c.header("Retry-After", String(retryAfterSeconds));
      return c.json({ error: "Too many requests. Please try again later." }, 429);
    }
    await next();
  };
}

/** Clears every counter; for tests. */
export function resetRateLimits() {
  windows.clear();
  nextSweepAt = 0;
}
