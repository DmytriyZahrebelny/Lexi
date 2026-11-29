import { describe, expect, it } from "vitest";

import { reviewGradeSchema } from "../reviews";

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
