import { describe, expect, it } from "vitest";

import { addCardSchema, updateCardSchema } from "../cards";

describe("addCardSchema", () => {
  it.each([
    ["  Serendipity ", "serendipity"],
    ["Ice   Cream", "ice cream"],
    ["o’clock", "o'clock"],
    ["Well-Known", "well-known"],
    ["café", "café"],
  ])("normalizes %j to %j", (input, expected) => {
    expect(addCardSchema.parse({ term: input }).term).toBe(expected);
  });

  it.each(["", "   ", "word123", "hello!", "-dash", "double--dash", "trailing'", "a/b"])("rejects %j", (term) => {
    expect(addCardSchema.safeParse({ term }).success).toBe(false);
  });

  it("rejects terms longer than 64 characters", () => {
    expect(addCardSchema.safeParse({ term: "a".repeat(65) }).success).toBe(false);
    expect(addCardSchema.safeParse({ term: "a".repeat(64) }).success).toBe(true);
  });
});

describe("updateCardSchema", () => {
  it("trims the note", () => {
    expect(updateCardSchema.parse({ note: "  remember the second sense  " }).note).toBe("remember the second sense");
  });

  it("treats an empty or blank note as no note", () => {
    expect(updateCardSchema.parse({ note: "" }).note).toBeNull();
    expect(updateCardSchema.parse({ note: "   " }).note).toBeNull();
    expect(updateCardSchema.parse({ note: null }).note).toBeNull();
  });

  it("rejects notes longer than 1000 characters", () => {
    expect(updateCardSchema.safeParse({ note: "a".repeat(1001) }).success).toBe(false);
  });

  it("requires the note field", () => {
    expect(updateCardSchema.safeParse({}).success).toBe(false);
  });
});
