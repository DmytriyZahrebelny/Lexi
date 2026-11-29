import { z } from "zod";

// Letters (any script, e.g. "café"), with single spaces, hyphens or apostrophes between them:
// "ice cream", "well-known", "o'clock".
const TERM_PATTERN = /^\p{L}+(?:[ '-]\p{L}+)*$/u;

export const addCardSchema = z.object({
  term: z
    .string()
    .trim()
    .toLowerCase()
    // Normalize so "Ice  Cream" and "ice cream" are the same cached word.
    .transform((term) => term.replace(/\s+/g, " ").replaceAll("’", "'"))
    .pipe(
      z
        .string()
        .min(1, "Enter a word")
        .max(64, "Words can be at most 64 characters")
        .regex(TERM_PATTERN, "Use letters, spaces, hyphens or apostrophes only"),
    ),
});
export type AddCardInput = z.input<typeof addCardSchema>;

export const updateCardSchema = z.object({
  note: z
    .string()
    .trim()
    .max(1000, "Notes can be at most 1000 characters")
    .nullable()
    .transform((note) => note || null),
});
export type UpdateCardInput = z.input<typeof updateCardSchema>;

export const cardSchema = z.object({
  id: z.string(),
  note: z.string().nullable(),
  easeFactor: z.number(),
  intervalDays: z.number(),
  repetitions: z.number(),
  dueAt: z.string(),
  createdAt: z.string(),
  word: z.object({
    term: z.string(),
    partOfSpeech: z.string(),
    definition: z.string(),
    example: z.string().nullable(),
    audioUrl: z.string().nullable(),
  }),
});
export type Card = z.infer<typeof cardSchema>;

export const cardListSchema = z.array(cardSchema);
