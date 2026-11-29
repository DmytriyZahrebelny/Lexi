import { describe, expect, it } from "vitest";

import { loginSchema, registerSchema } from "../auth";

describe("registerSchema", () => {
  it("accepts a valid email and an 8+ character password", () => {
    const result = registerSchema.safeParse({
      email: "user@example.com",
      password: "correct-horse",
    });
    expect(result.success).toBe(true);
  });

  it("trims and lowercases the email", () => {
    const result = registerSchema.parse({
      email: "  User@Example.COM ",
      password: "correct-horse",
    });
    expect(result.email).toBe("user@example.com");
  });

  it("leaves the password untouched", () => {
    const result = registerSchema.parse({
      email: "user@example.com",
      password: "  Correct-Horse  ",
    });
    expect(result.password).toBe("  Correct-Horse  ");
  });

  it("rejects an invalid email", () => {
    const result = registerSchema.safeParse({
      email: "not-an-email",
      password: "correct-horse",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a password shorter than 8 characters", () => {
    const result = registerSchema.safeParse({
      email: "user@example.com",
      password: "short",
    });
    expect(result.success).toBe(false);
  });
});

describe("registerSchema timezone", () => {
  const credentials = { email: "user@example.com", password: "correct-horse" };

  it("is optional", () => {
    expect(registerSchema.parse(credentials).timezone).toBeUndefined();
  });

  it("accepts an IANA timezone", () => {
    expect(registerSchema.parse({ ...credentials, timezone: "Europe/Kyiv" }).timezone).toBe("Europe/Kyiv");
  });

  it("rejects an unknown timezone", () => {
    expect(registerSchema.safeParse({ ...credentials, timezone: "Mars/Olympus_Mons" }).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("accepts the same credentials as registerSchema", () => {
    const input = { email: "user@example.com", password: "correct-horse" };
    expect(loginSchema.safeParse(input).success).toBe(true);
  });

  it("strips a timezone, which only applies at register", () => {
    const result = loginSchema.parse({ email: "user@example.com", password: "correct-horse", timezone: "Europe/Kyiv" });
    expect(result).not.toHaveProperty("timezone");
  });
});
