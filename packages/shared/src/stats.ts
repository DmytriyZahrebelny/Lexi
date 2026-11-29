import { z } from "zod";

export const statsSchema = z.object({
  // Cards due before the end of the user's local day, overdue ones included.
  dueToday: z.number().int().nonnegative(),
  // Cards scheduled at least 21 days out (decision D2).
  learned: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  // Consecutive local days with at least one review, ending today or yesterday.
  streak: z.number().int().nonnegative(),
});
export type Stats = z.infer<typeof statsSchema>;
