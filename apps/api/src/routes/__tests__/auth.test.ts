import { userSchema } from "@lexi/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { app } from "../../app";
import { db, pool } from "../../db/client";
import { users } from "../../db/schema";
import { SESSION_COOKIE_NAME } from "../../lib/session";
import { resetDatabase } from "../../test-utils/reset-database";

const credentials = { email: "user@example.com", password: "correct-horse" };

function postJson(path: string, body: unknown) {
  return app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function sessionCookie(response: Response): string {
  const match = response.headers.get("set-cookie")?.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  if (!match) {
    throw new Error("Response did not set a session cookie");
  }
  return `${SESSION_COOKIE_NAME}=${match[1]}`;
}

async function register(body: unknown = credentials) {
  const response = await postJson("/auth/register", body);
  expect(response.status).toBe(201);
  return response;
}

beforeEach(resetDatabase);
afterAll(() => pool.end());

describe("POST /auth/register", () => {
  it("creates the user and sets an httpOnly session cookie", async () => {
    const response = await register();

    const user = userSchema.parse(await response.json());
    expect(user.email).toBe(credentials.email);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  });

  it("stores the email trimmed and lowercased", async () => {
    const response = await register({ ...credentials, email: "  User@Example.COM " });

    expect(userSchema.parse(await response.json()).email).toBe("user@example.com");
  });

  it("stores the timezone sent at register", async () => {
    await register({ ...credentials, timezone: "Europe/Kyiv" });

    const user = await db.query.users.findFirst({ where: eq(users.email, credentials.email) });
    expect(user?.timezone).toBe("Europe/Kyiv");
  });

  it("defaults the timezone to UTC when none is sent", async () => {
    await register();

    const user = await db.query.users.findFirst({ where: eq(users.email, credentials.email) });
    expect(user?.timezone).toBe("UTC");
  });

  it("rejects an unknown timezone", async () => {
    const response = await postJson("/auth/register", { ...credentials, timezone: "Mars/Olympus_Mons" });

    expect(response.status).toBe(400);
  });

  it("rejects an email that is already registered, regardless of case", async () => {
    await register();

    const response = await postJson("/auth/register", { ...credentials, email: "USER@example.com" });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Email is already registered" });
  });

  it("rejects an invalid body", async () => {
    const response = await postJson("/auth/register", { email: "not-an-email", password: "short" });

    expect(response.status).toBe(400);
  });
});

describe("POST /auth/login", () => {
  it("logs in with the right password and sets a session cookie", async () => {
    await register();

    const response = await postJson("/auth/login", { ...credentials, email: "User@Example.com" });

    expect(response.status).toBe(200);
    expect(userSchema.parse(await response.json()).email).toBe(credentials.email);
    expect(sessionCookie(response)).toContain(`${SESSION_COOKIE_NAME}=`);
  });

  it("rejects a wrong password", async () => {
    await register();

    const response = await postJson("/auth/login", { ...credentials, password: "wrong-password" });

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("rejects an unknown email with the same error as a wrong password", async () => {
    const response = await postJson("/auth/login", credentials);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Invalid email or password" });
  });
});

describe("GET /auth/me", () => {
  it("returns the current user when the session cookie is present", async () => {
    const cookie = sessionCookie(await register());

    const response = await app.request("/auth/me", { headers: { Cookie: cookie } });

    expect(response.status).toBe(200);
    expect(userSchema.parse(await response.json()).email).toBe(credentials.email);
  });

  it("rejects a request without a session cookie", async () => {
    const response = await app.request("/auth/me");

    expect(response.status).toBe(401);
  });

  it("rejects a tampered session cookie", async () => {
    const cookie = sessionCookie(await register());

    const response = await app.request("/auth/me", { headers: { Cookie: `${cookie}tampered` } });

    expect(response.status).toBe(401);
  });

  it("rejects a valid token whose user no longer exists", async () => {
    const cookie = sessionCookie(await register());
    await resetDatabase();

    const response = await app.request("/auth/me", { headers: { Cookie: cookie } });

    expect(response.status).toBe(401);
  });
});

describe("POST /auth/logout", () => {
  it("clears the session cookie", async () => {
    const cookie = sessionCookie(await register());

    const response = await app.request("/auth/logout", { method: "POST", headers: { Cookie: cookie } });

    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toMatch(new RegExp(`${SESSION_COOKIE_NAME}=;.*Max-Age=0`, "i"));
  });
});
