import { statsSchema } from "@lexi/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { app } from "../../app";
import { db, pool } from "../../db/client";
import { cards, reviews, words } from "../../db/schema";
import { createSignedInUser, createSignedInUserInTimezone } from "../../test-utils/http";
import { resetDatabase } from "../../test-utils/reset-database";
import { DAY_MS, MINUTE_MS, offset, tokyoMidnightToday } from "../../test-utils/time";

let termCounter = 0;
async function insertCard(userId: string, values: { dueAt?: Date; intervalDays?: number } = {}) {
  termCounter += 1;
  const [word] = await db
    .insert(words)
    .values({ term: `word${termCounter}`, partOfSpeech: "noun", definition: "A word." })
    .returning();
  const [card] = await db
    .insert(cards)
    .values({ userId, wordId: word!.id, dueAt: values.dueAt ?? offset(new Date(), DAY_MS * 30), ...values })
    .returning();
  return card!;
}

async function insertReviews(userId: string, reviewedAts: Date[]) {
  const card = await insertCard(userId);
  for (const reviewedAt of reviewedAts) {
    await db.insert(reviews).values({ cardId: card.id, userId, grade: 4, reviewedAt });
  }
}

async function getStats(cookie: string) {
  const response = await app.request("/stats", { headers: { Cookie: cookie } });
  expect(response.status).toBe(200);
  return statsSchema.parse(await response.json());
}

beforeEach(resetDatabase);
afterAll(() => pool.end());

describe("GET /stats", () => {
  it("requires a session", async () => {
    expect((await app.request("/stats")).status).toBe(401);
  });

  it("is all zeros for a new user", async () => {
    const { cookie } = await createSignedInUser();

    expect(await getStats(cookie)).toEqual({ dueToday: 0, learned: 0, total: 0, streak: 0 });
  });

  it("counts all cards and those scheduled at least 21 days out as learned", async () => {
    const { user, cookie } = await createSignedInUser();
    await insertCard(user.id, { intervalDays: 0 });
    await insertCard(user.id, { intervalDays: 20 });
    await insertCard(user.id, { intervalDays: 21 });
    await insertCard(user.id, { intervalDays: 60 });

    expect(await getStats(cookie)).toMatchObject({ total: 4, learned: 2 });
  });

  it("counts cards due before the end of the user's local day, overdue ones included", async () => {
    const { user, cookie } = await createSignedInUserInTimezone("Asia/Tokyo");
    const endOfTokyoToday = offset(tokyoMidnightToday(), DAY_MS);
    await insertCard(user.id, { dueAt: offset(new Date(), -3 * DAY_MS) });
    await insertCard(user.id, { dueAt: offset(endOfTokyoToday, -MINUTE_MS) });
    await insertCard(user.id, { dueAt: offset(endOfTokyoToday, MINUTE_MS) });

    expect(await getStats(cookie)).toMatchObject({ total: 3, dueToday: 2 });
  });

  it("only counts the user's own cards and reviews", async () => {
    const { cookie } = await createSignedInUser();
    const other = await createSignedInUser("other@example.com");
    await insertCard(other.user.id, { dueAt: new Date(), intervalDays: 30 });
    await insertReviews(other.user.id, [new Date()]);

    expect(await getStats(cookie)).toEqual({ dueToday: 0, learned: 0, total: 0, streak: 0 });
  });

  describe("streak", () => {
    it("counts consecutive days with reviews", async () => {
      const { user, cookie } = await createSignedInUser();
      const now = new Date();
      await insertReviews(user.id, [now, offset(now, -DAY_MS), offset(now, -2 * DAY_MS), offset(now, -4 * DAY_MS)]);

      expect((await getStats(cookie)).streak).toBe(3);
    });

    it("splits days at the user's local midnight, not UTC's", async () => {
      const { user, cookie } = await createSignedInUserInTimezone("Asia/Tokyo");
      const midnight = tokyoMidnightToday();
      // One minute either side of Tokyo midnight: yesterday and today there, though both fall on one UTC date.
      await insertReviews(user.id, [offset(midnight, -MINUTE_MS), offset(midnight, MINUTE_MS)]);

      expect((await getStats(cookie)).streak).toBe(2);
    });

    it("keeps the streak through today when the last review was yesterday", async () => {
      const { user, cookie } = await createSignedInUserInTimezone("Asia/Tokyo");
      await insertReviews(user.id, [offset(tokyoMidnightToday(), -MINUTE_MS)]);

      expect((await getStats(cookie)).streak).toBe(1);
    });

    it("is 0 when the last review was before yesterday", async () => {
      const { user, cookie } = await createSignedInUserInTimezone("Asia/Tokyo");
      await insertReviews(user.id, [offset(tokyoMidnightToday(), -DAY_MS - MINUTE_MS)]);

      expect((await getStats(cookie)).streak).toBe(0);
    });
  });
});
