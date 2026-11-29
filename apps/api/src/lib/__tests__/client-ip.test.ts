import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { clientIp } from "../client-ip";

async function ipSeen(hops: number, forwardedFor?: string) {
  const app = new Hono();
  app.get("/", (c) => c.text(clientIp(c, hops)));
  const response = await app.request("/", { headers: forwardedFor ? { "x-forwarded-for": forwardedFor } : {} });
  return response.text();
}

describe("clientIp", () => {
  it("ignores X-Forwarded-For when no proxy is trusted", async () => {
    // app.request() has no socket, so the fallback is used.
    expect(await ipSeen(0, "203.0.113.7")).toBe("unknown");
  });

  it("takes the address added by the one trusted proxy", async () => {
    expect(await ipSeen(1, "203.0.113.7")).toBe("203.0.113.7");
  });

  it("ignores addresses the client put in the header itself", async () => {
    expect(await ipSeen(1, "198.51.100.1, 203.0.113.7")).toBe("203.0.113.7");
  });

  it("counts trusted hops from the right", async () => {
    expect(await ipSeen(2, "198.51.100.1, 203.0.113.7, 10.0.0.2")).toBe("203.0.113.7");
  });

  it("falls back when the header has fewer entries than trusted hops", async () => {
    expect(await ipSeen(2, "203.0.113.7")).toBe("unknown");
    expect(await ipSeen(1)).toBe("unknown");
  });
});
