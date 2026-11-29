import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { resetDatabase } from "../../test-utils/reset-database";
import { db, pool } from "../client";
import { cards, reviews, users, words } from "../schema";

async function insertUser(email = "user@example.com") {
  const [user] = await db.insert(users).values({ email, passwordHash: "not-a-real-hash" }).returning();
  return user!;
}

async function insertWord(term = "serendipity") {
  const [word] = await db
    .insert(words)
    .values({ term, partOfSpeech: "noun", definition: "A happy accident." })
    .returning();
  return word!;
}

async function insertCard(userId: string, wordId: string) {
  const [card] = await db.insert(cards).values({ userId, wordId }).returning();
  return card!;
}

beforeEach(resetDatabase);
afterAll(() => pool.end());

describe("database schema", () => {
  it("defaults a user's timezone to UTC", async () => {
    const user = await insertUser();

    expect(user.timezone).toBe("UTC");
  });

  it("starts a new card with the initial SM-2 state, due now", async () => {
    const user = await insertUser();
    const word = await insertWord();
    const before = Date.now();

    const card = await insertCard(user.id, word.id);

    expect(card).toMatchObject({ easeFactor: 2.5, intervalDays: 0, repetitions: 0, note: null });
    expect(card.dueAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(card.dueAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("loads a card with its word and user through relations", async () => {
    const user = await insertUser();
    const word = await insertWord();
    const card = await insertCard(user.id, word.id);

    const loaded = await db.query.cards.findFirst({ where: eq(cards.id, card.id), with: { word: true, user: true } });

    expect(loaded?.word.term).toBe("serendipity");
    expect(loaded?.user.email).toBe("user@example.com");
  });

  it("does not allow the same word twice in one user's list", async () => {
    const user = await insertUser();
    const word = await insertWord();
    await insertCard(user.id, word.id);

    await expect(insertCard(user.id, word.id)).rejects.toThrow();
  });

  it("lets different users add the same word", async () => {
    const word = await insertWord();
    const first = await insertUser("first@example.com");
    const second = await insertUser("second@example.com");

    await insertCard(first.id, word.id);
    await expect(insertCard(second.id, word.id)).resolves.toBeDefined();
  });

  it("keeps one cached row per term", async () => {
    await insertWord();

    await expect(insertWord()).rejects.toThrow();
  });

  it("only accepts review grades from 0 to 5", async () => {
    const user = await insertUser();
    const card = await insertCard(user.id, (await insertWord()).id);

    await expect(db.insert(reviews).values({ cardId: card.id, userId: user.id, grade: 5 })).resolves.toBeDefined();
    await expect(db.insert(reviews).values({ cardId: card.id, userId: user.id, grade: 6 })).rejects.toThrow();
    await expect(db.insert(reviews).values({ cardId: card.id, userId: user.id, grade: -1 })).rejects.toThrow();
  });

  it("deletes a card's reviews with the card, but keeps the cached word", async () => {
    const user = await insertUser();
    const word = await insertWord();
    const card = await insertCard(user.id, word.id);
    await db.insert(reviews).values({ cardId: card.id, userId: user.id, grade: 4 });

    await db.delete(cards).where(eq(cards.id, card.id));

    expect(await db.select().from(reviews)).toHaveLength(0);
    expect(await db.select().from(words)).toHaveLength(1);
  });

  it("deletes a user's cards and reviews with the user", async () => {
    const user = await insertUser();
    const card = await insertCard(user.id, (await insertWord()).id);
    await db.insert(reviews).values({ cardId: card.id, userId: user.id, grade: 4 });

    await db.delete(users).where(eq(users.id, user.id));

    expect(await db.select().from(cards)).toHaveLength(0);
    expect(await db.select().from(reviews)).toHaveLength(0);
  });

  it("refuses to delete a cached word that a card still uses", async () => {
    const user = await insertUser();
    const word = await insertWord();
    await insertCard(user.id, word.id);

    await expect(db.delete(words).where(eq(words.id, word.id))).rejects.toThrow();
  });
});
