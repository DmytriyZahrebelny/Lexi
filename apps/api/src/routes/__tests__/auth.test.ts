import { userSchema } from "@lexi/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { app } from "../../app";
import { db, pool } from "../../db/client";
import { users } from "../../db/schema";
import { SESSION_COOKIE_NAME } from "../../lib/session";
import { postJson, sessionCookie } from "../../test-utils/http";
import { resetDatabase } from "../../test-utils/reset-database";

const credentials = { email: "user@example.com", password: "correct-horse" };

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

describe("rate limits", () => {
  function fromIp(ip: string, path: string, body: unknown) {
    return app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
      body: JSON.stringify(body),
    });
  }

  it("blocks an account after 10 login attempts in 15 minutes, even with the right password", async () => {
    await register();
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await fromIp(`203.0.113.${attempt}`, "/auth/login", { ...credentials, password: "wrong-password" });
      expect(response.status).toBe(401);
    }

    const response = await fromIp("203.0.113.99", "/auth/login", { ...credentials, email: "USER@example.com" });

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).not.toBeNull();
  });

  it("blocks an address after 30 login attempts in 15 minutes, across accounts", async () => {
    for (let attempt = 0; attempt < 30; attempt++) {
      const response = await fromIp("203.0.113.7", "/auth/login", { ...credentials, email: `user${attempt}@example.com` });
      expect(response.status).toBe(401);
    }

    expect((await fromIp("203.0.113.7", "/auth/login", credentials)).status).toBe(429);
    expect((await fromIp("203.0.113.8", "/auth/login", { ...credentials, email: "other@example.com" })).status).toBe(401);
  });

  it("blocks an address after 10 registration attempts in an hour", async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      // Invalid bodies still count: the limit runs before validation.
      expect((await fromIp("203.0.113.7", "/auth/register", { email: "nope" })).status).toBe(400);
    }

    expect((await fromIp("203.0.113.7", "/auth/register", credentials)).status).toBe(429);
    expect((await fromIp("203.0.113.8", "/auth/register", credentials)).status).toBe(201);
  });
});

describe("malformed requests", () => {
  it("answers 400, not 500, for a body that isn't JSON", async () => {
    const response = await app.request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });

    expect(response.status).toBe(400);
  });
});
