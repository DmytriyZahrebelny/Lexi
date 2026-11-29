import { describe, expect, it } from "vitest";

import { computeStreak } from "../streak";

describe("computeStreak", () => {
  it("is 0 without any reviews", () => {
    expect(computeStreak([], "2026-06-10")).toBe(0);
  });

  it("is 1 when the only review was today", () => {
    expect(computeStreak(["2026-06-10"], "2026-06-10")).toBe(1);
  });

  it("is still 1 when the only review was yesterday", () => {
    expect(computeStreak(["2026-06-09"], "2026-06-10")).toBe(1);
  });

  it("is 0 once a whole day has passed without a review", () => {
    expect(computeStreak(["2026-06-08", "2026-06-07"], "2026-06-10")).toBe(0);
  });

  it("counts back through consecutive days", () => {
    expect(computeStreak(["2026-06-10", "2026-06-09", "2026-06-08"], "2026-06-10")).toBe(3);
  });

  it("counts from yesterday when today has no review yet", () => {
    expect(computeStreak(["2026-06-09", "2026-06-08"], "2026-06-10")).toBe(2);
  });

  it("stops at the first gap", () => {
    expect(computeStreak(["2026-06-10", "2026-06-09", "2026-06-07", "2026-06-06"], "2026-06-10")).toBe(2);
  });

  it("ignores order and duplicates", () => {
    expect(computeStreak(["2026-06-08", "2026-06-10", "2026-06-09", "2026-06-10"], "2026-06-10")).toBe(3);
  });

  it("crosses month, leap-day and year boundaries", () => {
    expect(computeStreak(["2028-03-01", "2028-02-29", "2028-02-28"], "2028-03-01")).toBe(3);
    expect(computeStreak(["2027-01-01", "2026-12-31"], "2027-01-01")).toBe(2);
  });
});
