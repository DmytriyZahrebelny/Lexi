import { zValidator } from "@hono/zod-validator";
import { loginSchema, registerSchema, type User } from "@lexi/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";

import { db } from "../db/client";
import { users } from "../db/schema";
import { clientIp } from "../lib/client-ip";
import { hashPassword, verifyPassword } from "../lib/password";
import { rateLimit } from "../lib/rate-limit";
import { createSessionToken, SESSION_COOKIE_NAME, sessionCookieOptions } from "../lib/session";
import { requireAuth, type AuthVariables } from "../middleware/auth";

export const authRoutes = new Hono<{ Variables: AuthVariables }>();

const MINUTE_MS = 60 * 1000;

const registerLimit = rateLimit({ name: "register-ip", limit: 10, windowMs: 60 * MINUTE_MS, key: clientIp });
const loginIpLimit = rateLimit({ name: "login-ip", limit: 30, windowMs: 15 * MINUTE_MS, key: clientIp });
// Per account as well, so password guessing is capped even when attempts come from many addresses (or when the
// API can't see client addresses because no trusted proxy is configured). Runs after validation, so the body
// is known to be valid; the email is normalized the same way loginSchema does.
const loginEmailLimit = rateLimit({
  name: "login-email",
  limit: 10,
  windowMs: 15 * MINUTE_MS,
  key: async (c) => {
    const { email } = await c.req.json<{ email: string }>();
    return email.trim().toLowerCase();
  },
});

function toUser(row: { id: string; email: string; createdAt: Date }): User {
  return { id: row.id, email: row.email, createdAt: row.createdAt.toISOString() };
}

authRoutes.post("/register", registerLimit, zValidator("json", registerSchema), async (c) => {
  const { email, password, timezone } = c.req.valid("json");

  const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existing) {
    return c.json({ error: "Email is already registered" }, 409);
  }

  const passwordHash = await hashPassword(password);
  const [user] = await db.insert(users).values({ email, passwordHash, timezone }).returning();
  if (!user) {
    return c.json({ error: "Failed to create user" }, 500);
  }

  const token = await createSessionToken(user.id);
  setCookie(c, SESSION_COOKIE_NAME, token, sessionCookieOptions);

  return c.json(toUser(user), 201);
});

authRoutes.post("/login", loginIpLimit, zValidator("json", loginSchema), loginEmailLimit, async (c) => {
  const { email, password } = c.req.valid("json");

  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (!user || !(await verifyPassword(user.passwordHash, password))) {
    return c.json({ error: "Invalid email or password" }, 401);
  }

  const token = await createSessionToken(user.id);
  setCookie(c, SESSION_COOKIE_NAME, token, sessionCookieOptions);

  return c.json(toUser(user));
});

authRoutes.post("/logout", (c) => {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
  return c.body(null, 204);
});

authRoutes.get("/me", requireAuth, async (c) => {
  const userId = c.get("userId");
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  return c.json(toUser(user));
});

