import { z } from "zod";

// The four buttons a user can press after revealing a card.
export const reviewGradeSchema = z.enum(["again", "hard", "good", "easy"]);
export type ReviewGrade = z.infer<typeof reviewGradeSchema>;
