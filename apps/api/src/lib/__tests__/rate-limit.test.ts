import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { rateLimit } from "../rate-limit";

function appWithLimit(limit: number, windowMs = 60_000) {
  const app = new Hono();
  app.get("/", rateLimit({ name: "test", limit, windowMs, key: (c) => c.req.header("x-client") ?? "none" }), (c) =>
    c.text("ok"),
  );
  return app;
}

function request(app: Hono, client = "a") {
  return app.request("/", { headers: { "x-client": client } });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("rateLimit", () => {
  it("allows up to the limit, then answers 429 with Retry-After", async () => {
    const app = appWithLimit(2);

    expect((await request(app)).status).toBe(200);
    expect((await request(app)).status).toBe(200);
    const limited = await request(app);

    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: "Too many requests. Please try again later." });
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(limited.headers.get("retry-after"))).toBeLessThanOrEqual(60);
  });

  it("counts each key separately", async () => {
    const app = appWithLimit(1);

    expect((await request(app, "a")).status).toBe(200);
    expect((await request(app, "a")).status).toBe(429);
    expect((await request(app, "b")).status).toBe(200);
  });

  it("starts a new window once the old one has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T09:00:00Z"));
    const app = appWithLimit(1, 60_000);

    expect((await request(app)).status).toBe(200);
    expect((await request(app)).status).toBe(429);

    vi.setSystemTime(new Date("2026-06-01T09:01:00Z"));
    expect((await request(app)).status).toBe(200);
  });

  it("keeps separate counters for limits with different names", async () => {
    const app = new Hono();
    const key = () => "same-client";
    app.get("/one", rateLimit({ name: "one", limit: 1, windowMs: 60_000, key }), (c) => c.text("ok"));
    app.get("/two", rateLimit({ name: "two", limit: 1, windowMs: 60_000, key }), (c) => c.text("ok"));

    expect((await app.request("/one")).status).toBe(200);
    expect((await app.request("/two")).status).toBe(200);
    expect((await app.request("/one")).status).toBe(429);
  });
});
