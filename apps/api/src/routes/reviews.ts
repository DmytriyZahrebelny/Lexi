import { zValidator } from "@hono/zod-validator";
import { reviewSchema, type Card } from "@lexi/shared";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { db } from "../db/client";
import { cards, reviews, words } from "../db/schema";
import { toCard } from "../lib/card-response";
import { GRADE_QUALITY, scheduleReview } from "../lib/sm2";
import { requireAuth, type AuthVariables } from "../middleware/auth";

export const reviewsRoutes = new Hono<{ Variables: AuthVariables }>();

reviewsRoutes.use("*", requireAuth);

const dueQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

reviewsRoutes.get("/due", zValidator("query", dueQuerySchema), async (c) => {
  const userId = c.get("userId");
  const { limit } = c.req.valid("query");

  const rows = await db.query.cards.findMany({
    where: and(eq(cards.userId, userId), lte(cards.dueAt, sql`now()`)),
    with: { word: true },
    orderBy: [asc(cards.dueAt), asc(cards.createdAt)],
    limit,
  });

  return c.json(rows.map((row) => toCard(row, row.word)));
});

type ReviewOutcome =
  | { status: "reviewed"; card: Card }
  | { status: "not-found" }
  | { status: "not-due" };

reviewsRoutes.post("/", zValidator("json", reviewSchema), async (c) => {
  const userId = c.get("userId");
  const { cardId, grade } = c.req.valid("json");

  const outcome = await db.transaction(async (tx): Promise<ReviewOutcome> => {
    // Lock the card so two submissions of the same review (e.g. a double click) are graded one after the other.
    const [locked] = await tx
      .select({ card: cards, word: words, isDue: sql<boolean>`${cards.dueAt} <= now()` })
      .from(cards)
      .innerJoin(words, eq(words.id, cards.wordId))
      .where(and(eq(cards.id, cardId), eq(cards.userId, userId)))
      .for("update", { of: cards });
    if (!locked) {
      return { status: "not-found" };
    }
    // Once graded, a card isn't due again until its new due date, so a repeated submission is rejected
    // instead of advancing the schedule twice.
    if (!locked.isDue) {
      return { status: "not-due" };
    }

    const next = scheduleReview(locked.card, grade, new Date());
    const [updated] = await tx.update(cards).set(next).where(eq(cards.id, cardId)).returning();
    await tx.insert(reviews).values({ cardId, userId, grade: GRADE_QUALITY[grade] });

    return { status: "reviewed", card: toCard(updated!, locked.word) };
  });

  switch (outcome.status) {
    case "not-found":
      return c.json({ error: "Card not found" }, 404);
    case "not-due":
      return c.json({ error: "This card isn't due for review yet" }, 409);
    case "reviewed":
      return c.json(outcome.card);
  }
});
