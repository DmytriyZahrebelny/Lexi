import { app } from "../app";
import { db } from "../db/client";
import { users } from "../db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "../lib/session";

export function jsonRequest(method: string, path: string, body?: unknown, cookie?: string) {
  return app.request(path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function postJson(path: string, body: unknown, cookie?: string) {
  return jsonRequest("POST", path, body, cookie);
}

export function sessionCookie(response: Response): string {
  const match = response.headers.get("set-cookie")?.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  if (!match) {
    throw new Error("Response did not set a session cookie");
  }
  return `${SESSION_COOKIE_NAME}=${match[1]}`;
}

// Inserts a user and signs a session for them directly, skipping /auth/register's bcrypt cost.
export async function createSignedInUser(email = "user@example.com") {
  return createSignedInUserInTimezone("UTC", email);
}

export async function createSignedInUserInTimezone(timezone: string, email = "user@example.com") {
  const [user] = await db.insert(users).values({ email, passwordHash: "not-a-real-hash", timezone }).returning();
  const token = await createSessionToken(user!.id);
  return { user: user!, cookie: `${SESSION_COOKIE_NAME}=${token}` };
}
