import { zValidator } from "@hono/zod-validator";
import { addCardSchema, updateCardSchema } from "@lexi/shared";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { db } from "../db/client";
import { cards, words } from "../db/schema";
import { toCard, type WordRow } from "../lib/card-response";
import { clientIp } from "../lib/client-ip";
import { DictionaryUnavailableError, lookupWord, WordNotFoundError } from "../lib/dictionary";
import { rateLimit } from "../lib/rate-limit";
import { requireAuth, type AuthVariables } from "../middleware/auth";

export const cardsRoutes = new Hono<{ Variables: AuthVariables }>();

cardsRoutes.use("*", requireAuth);

const cardIdParam = zValidator("param", z.object({ id: z.uuid() }));

const HOUR_MS = 60 * 60 * 1000;

// Adding a word can call the outside dictionary API, so cap it per user and per address.
const addCardUserLimit = rateLimit<{ Variables: AuthVariables }>({
  name: "add-card-user",
  limit: 100,
  windowMs: HOUR_MS,
  key: (c) => c.get("userId"),
});
const addCardIpLimit = rateLimit({ name: "add-card-ip", limit: 300, windowMs: HOUR_MS, key: clientIp });

// Returns the cached word, looking it up and caching it first if nobody has added it before.
async function findOrFetchWord(term: string): Promise<WordRow> {
  const cached = await db.query.words.findFirst({ where: eq(words.term, term) });
  if (cached) {
    return cached;
  }

  const entry = await lookupWord(term);
  // Another request may have cached the same term meanwhile; keep whichever row landed first.
  await db.insert(words).values(entry).onConflictDoNothing({ target: words.term });
  const word = await db.query.words.findFirst({ where: eq(words.term, term) });
  if (!word) {
    throw new Error(`Word "${term}" missing right after caching it`);
  }
  return word;
}

cardsRoutes.post("/", addCardIpLimit, addCardUserLimit, zValidator("json", addCardSchema), async (c) => {
  const userId = c.get("userId");
  const { term } = c.req.valid("json");

  let word: WordRow;
  try {
    word = await findOrFetchWord(term);
  } catch (error) {
    if (error instanceof WordNotFoundError) {
      return c.json({ error: "Word not found" }, 404);
    }
    if (error instanceof DictionaryUnavailableError) {
      console.error(`Dictionary lookup failed for "${term}": ${error.message}`, error.cause ?? "");
      return c.json({ error: "The dictionary is unavailable. Try again in a moment." }, 502);
    }
    throw error;
  }

  const [card] = await db.insert(cards).values({ userId, wordId: word.id }).onConflictDoNothing().returning();
  if (!card) {
    return c.json({ error: "This word is already in your list" }, 409);
  }

  return c.json(toCard(card, word), 201);
});

cardsRoutes.get("/", async (c) => {
  const userId = c.get("userId");

  const rows = await db.query.cards.findMany({
    where: eq(cards.userId, userId),
    with: { word: true },
    orderBy: [desc(cards.createdAt)],
  });

  return c.json(rows.map((row) => toCard(row, row.word)));
});

cardsRoutes.patch("/:id", cardIdParam, zValidator("json", updateCardSchema), async (c) => {
  const userId = c.get("userId");
  const { id } = c.req.valid("param");
  const { note } = c.req.valid("json");

  const [updated] = await db
    .update(cards)
    .set({ note })
    .where(and(eq(cards.id, id), eq(cards.userId, userId)))
    .returning({ id: cards.id });
  if (!updated) {
    return c.json({ error: "Card not found" }, 404);
  }

  const card = await db.query.cards.findFirst({ where: eq(cards.id, updated.id), with: { word: true } });
  if (!card) {
    return c.json({ error: "Card not found" }, 404);
  }
  return c.json(toCard(card, card.word));
});

cardsRoutes.delete("/:id", cardIdParam, async (c) => {
  const userId = c.get("userId");
  const { id } = c.req.valid("param");

  const [deleted] = await db
    .delete(cards)
    .where(and(eq(cards.id, id), eq(cards.userId, userId)))
    .returning({ id: cards.id });
  if (!deleted) {
    return c.json({ error: "Card not found" }, 404);
  }

  return c.body(null, 204);
});
