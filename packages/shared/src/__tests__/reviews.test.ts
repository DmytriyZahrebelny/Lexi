import { describe, expect, it } from "vitest";

import { reviewGradeSchema, reviewSchema } from "../reviews";

describe("reviewGradeSchema", () => {
  it("accepts the four review buttons", () => {
    for (const grade of ["again", "hard", "good", "easy"]) {
      expect(reviewGradeSchema.safeParse(grade).success).toBe(true);
    }
  });

  it("rejects anything else, including raw SM-2 numbers", () => {
    expect(reviewGradeSchema.safeParse("perfect").success).toBe(false);
    expect(reviewGradeSchema.safeParse(4).success).toBe(false);
  });
});

describe("reviewSchema", () => {
  const cardId = "3f1c2a7e-8b4d-4c1e-9a2f-6d5e4c3b2a10";

  it("accepts a card id and a grade", () => {
    expect(reviewSchema.parse({ cardId, grade: "good" })).toEqual({ cardId, grade: "good" });
  });

  it("rejects a card id that isn't a UUID", () => {
    expect(reviewSchema.safeParse({ cardId: "card-1", grade: "good" }).success).toBe(false);
  });

  it("rejects an unknown grade", () => {
    expect(reviewSchema.safeParse({ cardId, grade: "perfect" }).success).toBe(false);
  });
});
