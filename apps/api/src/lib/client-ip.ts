import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

import { env } from "../env";

/**
 * The client's IP address for rate limiting. Each trusted proxy appends the address it received the request
 * from to X-Forwarded-For, so with N trusted hops the client is the Nth entry from the right; anything further
 * left was sent by the client itself and can't be trusted.
 */
export function clientIp(c: Context, trustedProxyHops = env.TRUSTED_PROXY_HOPS): string {
  if (trustedProxyHops > 0) {
    const forwarded = (c.req.header("x-forwarded-for") ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    const client = forwarded[forwarded.length - trustedProxyHops];
    if (client) {
      return client;
    }
  }

  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    // No socket, e.g. requests made with app.request() in tests.
    return "unknown";
  }
}
