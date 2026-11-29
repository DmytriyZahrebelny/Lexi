import type { Stats } from "@lexi/shared";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";

import { db } from "../db/client";
import { cards, reviews, users } from "../db/schema";
import { endOfLocalToday, localDate } from "../lib/local-day";
import { computeStreak } from "../lib/streak";
import { requireAuth, type AuthVariables } from "../middleware/auth";

// A card scheduled at least this far out counts as learned — decision D2 in docs/implementation-plan.md.
const LEARNED_INTERVAL_DAYS = 21;

export const statsRoutes = new Hono<{ Variables: AuthVariables }>();

statsRoutes.use("*", requireAuth);

statsRoutes.get("/", async (c) => {
  const userId = c.get("userId");

  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { timezone: true } });
  if (!user) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const { timezone } = user;

  const [counts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      learned: sql<number>`(count(*) FILTER (WHERE ${cards.intervalDays} >= ${LEARNED_INTERVAL_DAYS}))::int`,
      dueToday: sql<number>`(count(*) FILTER (WHERE ${cards.dueAt} < ${endOfLocalToday(timezone)}))::int`,
      today: localDate(sql`now()`, timezone),
    })
    .from(cards)
    .where(eq(cards.userId, userId));

  const reviewDays = await db
    .selectDistinct({ day: localDate(reviews.reviewedAt, timezone) })
    .from(reviews)
    .where(eq(reviews.userId, userId));

  const stats: Stats = {
    dueToday: counts!.dueToday,
    learned: counts!.learned,
    total: counts!.total,
    streak: computeStreak(
      reviewDays.map((row) => row.day),
      counts!.today,
    ),
  };
  return c.json(stats);
});
