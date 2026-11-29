import { cardListSchema, cardSchema } from "@lexi/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { app } from "../../app";
import { db, pool } from "../../db/client";
import { cards, reviews, words } from "../../db/schema";
import { createSignedInUser, createSignedInUserInTimezone, postJson } from "../../test-utils/http";
import { resetDatabase } from "../../test-utils/reset-database";
import { DAY_MS, MINUTE_MS, offset, tokyoMidnightToday } from "../../test-utils/time";

const UNKNOWN_CARD_ID = "00000000-0000-4000-8000-000000000000";

async function insertCard(userId: string, term: string, dueAt: Date, createdAt = new Date()) {
  const [word] = await db
    .insert(words)
    .values({ term, partOfSpeech: "noun", definition: `The meaning of ${term}.` })
    .onConflictDoUpdate({ target: words.term, set: { term } })
    .returning();
  const [card] = await db.insert(cards).values({ userId, wordId: word!.id, dueAt, createdAt }).returning();
  return card!;
}

function secondsFromNow(seconds: number) {
  return new Date(Date.now() + seconds * 1000);
}

function getDue(cookie: string, query = "") {
  return app.request(`/reviews/due${query}`, { headers: { Cookie: cookie } });
}

// Adds a card through POST /cards (word pre-cached, so no dictionary lookup) so its due date comes from the database default.
async function addCardThroughApi(cookie: string): Promise<string> {
  const [word] = await db.insert(words).values({ term: "fresh", partOfSpeech: "adjective", definition: "New." }).returning();
  const response = await postJson("/cards", { term: word!.term }, cookie);
  expect(response.status).toBe(201);
  return cardSchema.parse(await response.json()).id;
}

beforeEach(resetDatabase);
afterAll(() => pool.end());

describe("authentication", () => {
  it("rejects GET /reviews/due without a session", async () => {
    expect((await app.request("/reviews/due")).status).toBe(401);
  });

  it("rejects POST /reviews without a session", async () => {
    expect((await postJson("/reviews", { cardId: UNKNOWN_CARD_ID, grade: "good" })).status).toBe(401);
  });
});

describe("GET /reviews/due", () => {
  it("returns the user's cards due by the end of their local day, most overdue first, with their words", async () => {
    const { user, cookie } = await createSignedInUserInTimezone("Asia/Tokyo");
    const endOfTokyoToday = offset(tokyoMidnightToday(), DAY_MS);
    await insertCard(user.id, "recent", secondsFromNow(-60));
    await insertCard(user.id, "overdue", secondsFromNow(-3 * 24 * 60 * 60));
    await insertCard(user.id, "later-today", offset(endOfTokyoToday, -MINUTE_MS));
    await insertCard(user.id, "tomorrow", offset(endOfTokyoToday, MINUTE_MS));

    const response = await getDue(cookie);

    expect(response.status).toBe(200);
    const due = cardListSchema.parse(await response.json());
    expect(due.map((card) => card.word.term)).toEqual(["overdue", "recent", "later-today"]);
    expect(due[0]!.word.definition).toBe("The meaning of overdue.");
  });

  it("includes a card that was just added", async () => {
    const { cookie } = await createSignedInUser();
    const added = await addCardThroughApi(cookie);

    const due = cardListSchema.parse(await (await getDue(cookie)).json());

    expect(due.map((card) => card.id)).toEqual([added]);
  });

  it("doesn't return other users' cards", async () => {
    const { cookie } = await createSignedInUser();
    const other = await createSignedInUser("other@example.com");
    await insertCard(other.user.id, "theirs", secondsFromNow(-60));

    expect(await (await getDue(cookie)).json()).toEqual([]);
  });

  it("orders cards due at the same moment by when they were added", async () => {
    const { user, cookie } = await createSignedInUser();
    const dueAt = secondsFromNow(-60);
    await insertCard(user.id, "second", dueAt, secondsFromNow(-10));
    await insertCard(user.id, "first", dueAt, secondsFromNow(-20));

    const due = cardListSchema.parse(await (await getDue(cookie)).json());

    expect(due.map((card) => card.word.term)).toEqual(["first", "second"]);
  });

  it("returns at most 20 cards by default and honours ?limit", async () => {
    const { user, cookie } = await createSignedInUser();
    for (let i = 0; i < 25; i++) {
      await insertCard(user.id, `word${String.fromCharCode(97 + i)}`, secondsFromNow(-60 - i));
    }

    expect(cardListSchema.parse(await (await getDue(cookie)).json())).toHaveLength(20);
    expect(cardListSchema.parse(await (await getDue(cookie, "?limit=3")).json())).toHaveLength(3);
  });

  it.each(["0", "101", "abc", "2.5"])("rejects ?limit=%s", async (limit) => {
    const { cookie } = await createSignedInUser();

    expect((await getDue(cookie, `?limit=${limit}`)).status).toBe(400);
  });
});

describe("POST /reviews", () => {
  it("schedules the card with SM-2, logs the review and returns the updated card", async () => {
    const { user, cookie } = await createSignedInUser();
    const card = await insertCard(user.id, "serendipity", secondsFromNow(-60));
    const before = Date.now();

    const response = await postJson("/reviews", { cardId: card.id, grade: "good" }, cookie);

    expect(response.status).toBe(200);
    const updated = cardSchema.parse(await response.json());
    expect(updated).toMatchObject({ id: card.id, easeFactor: 2.5, intervalDays: 1, repetitions: 1 });
    expect(updated.word.term).toBe("serendipity");
    expect(Date.parse(updated.dueAt)).toBeGreaterThanOrEqual(before + DAY_MS);
    expect(Date.parse(updated.dueAt)).toBeLessThanOrEqual(Date.now() + DAY_MS);

    const stored = await db.query.cards.findFirst({ where: eq(cards.id, card.id) });
    expect(stored).toMatchObject({ easeFactor: 2.5, intervalDays: 1, repetitions: 1 });
    expect(await db.select().from(reviews)).toEqual([
      expect.objectContaining({ cardId: card.id, userId: user.id, grade: 4 }),
    ]);
  });

  it("stores Again as SM-2 grade 1 and restarts the card", async () => {
    const { user, cookie } = await createSignedInUser();
    const [mature] = await db
      .update(cards)
      .set({ intervalDays: 15, repetitions: 3 })
      .where(eq(cards.id, (await insertCard(user.id, "serendipity", secondsFromNow(-60))).id))
      .returning();

    const response = await postJson("/reviews", { cardId: mature!.id, grade: "again" }, cookie);

    expect(cardSchema.parse(await response.json())).toMatchObject({ easeFactor: 1.96, intervalDays: 1, repetitions: 0 });
    expect((await db.select().from(reviews))[0]?.grade).toBe(1);
  });

  it("removes a graded card from the due list", async () => {
    const { user, cookie } = await createSignedInUser();
    const card = await insertCard(user.id, "serendipity", secondsFromNow(-60));

    await postJson("/reviews", { cardId: card.id, grade: "easy" }, cookie);

    expect(await (await getDue(cookie)).json()).toEqual([]);
  });

  it("accepts grading a card that is due later today", async () => {
    const { user, cookie } = await createSignedInUserInTimezone("Asia/Tokyo");
    const card = await insertCard(user.id, "serendipity", offset(tokyoMidnightToday(), DAY_MS - MINUTE_MS));

    const response = await postJson("/reviews", { cardId: card.id, grade: "good" }, cookie);

    expect(response.status).toBe(200);
  });

  it("rejects grading a card that isn't due until a later day, changing nothing", async () => {
    const { user, cookie } = await createSignedInUserInTimezone("Asia/Tokyo");
    const card = await insertCard(user.id, "serendipity", offset(tokyoMidnightToday(), DAY_MS + MINUTE_MS));

    const response = await postJson("/reviews", { cardId: card.id, grade: "good" }, cookie);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "This card isn't due for review yet" });
    expect(await db.query.cards.findFirst({ where: eq(cards.id, card.id) })).toEqual(card);
    expect(await db.select().from(reviews)).toHaveLength(0);
  });

  it("waits for a review of the same card that is in progress, then rejects the duplicate", async () => {
    const { user, cookie } = await createSignedInUser();
    const card = await insertCard(user.id, "serendipity", secondsFromNow(-60));

    // Play the part of a first submission that has locked the card and rescheduled it but not committed yet.
    const firstReview = await pool.connect();
    try {
      await firstReview.query("BEGIN");
      await firstReview.query("SELECT 1 FROM cards WHERE id = $1 FOR UPDATE", [card.id]);
      await firstReview.query("UPDATE cards SET due_at = now() + interval '1 day', repetitions = 1 WHERE id = $1", [
        card.id,
      ]);

      let settled = false;
      const duplicate = Promise.resolve(postJson("/reviews", { cardId: card.id, grade: "good" }, cookie)).finally(() => {
        settled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(settled).toBe(false);

      await firstReview.query("COMMIT");
      const response = await duplicate;

      expect(response.status).toBe(409);
      expect(await db.select().from(reviews)).toHaveLength(0);
      expect(await db.query.cards.findFirst({ where: eq(cards.id, card.id) })).toMatchObject({ repetitions: 1 });
    } finally {
      firstReview.release();
    }
  });

  it("advances the schedule across successive reviews", async () => {
    const { user, cookie } = await createSignedInUser();
    const card = await insertCard(user.id, "serendipity", secondsFromNow(-60));

    await postJson("/reviews", { cardId: card.id, grade: "good" }, cookie);
    await db.update(cards).set({ dueAt: secondsFromNow(-60) }).where(eq(cards.id, card.id));
    const response = await postJson("/reviews", { cardId: card.id, grade: "good" }, cookie);

    expect(cardSchema.parse(await response.json())).toMatchObject({ intervalDays: 6, repetitions: 2 });
    expect(await db.select().from(reviews)).toHaveLength(2);
  });

  it("doesn't let a user grade another user's card", async () => {
    const owner = await createSignedInUser("owner@example.com");
    const intruder = await createSignedInUser("intruder@example.com");
    const card = await insertCard(owner.user.id, "serendipity", secondsFromNow(-60));

    const response = await postJson("/reviews", { cardId: card.id, grade: "easy" }, intruder.cookie);

    expect(response.status).toBe(404);
    expect(await db.query.cards.findFirst({ where: eq(cards.id, card.id) })).toEqual(card);
    expect(await db.select().from(reviews)).toHaveLength(0);
  });

  it("returns 404 for a card that doesn't exist", async () => {
    const { cookie } = await createSignedInUser();

    expect((await postJson("/reviews", { cardId: UNKNOWN_CARD_ID, grade: "good" }, cookie)).status).toBe(404);
  });

  it.each([
    [{ cardId: "not-a-uuid", grade: "good" }],
    [{ cardId: UNKNOWN_CARD_ID, grade: "perfect" }],
    [{ cardId: UNKNOWN_CARD_ID }],
  ])("rejects the invalid body %j", async (body) => {
    const { cookie } = await createSignedInUser();

    expect((await postJson("/reviews", body, cookie)).status).toBe(400);
  });
});

