import { cardListSchema, cardSchema } from "@lexi/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "../../app";
import { db, pool } from "../../db/client";
import { cards, words } from "../../db/schema";
import { DictionaryUnavailableError, lookupWord, WordNotFoundError, type DictionaryEntry } from "../../lib/dictionary";
import { createSignedInUser, jsonRequest, postJson } from "../../test-utils/http";
import { resetDatabase } from "../../test-utils/reset-database";

vi.mock("../../lib/dictionary", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/dictionary")>()),
  lookupWord: vi.fn(),
}));

const lookupWordMock = vi.mocked(lookupWord);

function dictionaryEntry(term: string): DictionaryEntry {
  return {
    term,
    partOfSpeech: "noun",
    definition: `The meaning of ${term}.`,
    example: `An example with ${term}.`,
    audioUrl: `https://example.com/${encodeURIComponent(term)}.mp3`,
  };
}

async function addCard(term: string, cookie: string) {
  const response = await postJson("/cards", { term }, cookie);
  expect(response.status).toBe(201);
  return cardSchema.parse(await response.json());
}

beforeEach(async () => {
  await resetDatabase();
  lookupWordMock.mockReset();
  lookupWordMock.mockImplementation(async (term) => dictionaryEntry(term));
});
afterAll(() => pool.end());

describe("authentication", () => {
  it.each([
    ["POST", "/cards"],
    ["GET", "/cards"],
    ["PATCH", "/cards/00000000-0000-4000-8000-000000000000"],
    ["DELETE", "/cards/00000000-0000-4000-8000-000000000000"],
  ])("rejects %s %s without a session", async (method, path) => {
    const body = method === "GET" ? undefined : { term: "hello", note: null };

    const response = await jsonRequest(method, path, body);

    expect(response.status).toBe(401);
  });
});

describe("POST /cards", () => {
  it("looks the word up, caches it and creates a card that is due now", async () => {
    const { cookie } = await createSignedInUser();
    const before = Date.now();

    const card = await addCard("serendipity", cookie);

    expect(lookupWordMock).toHaveBeenCalledWith("serendipity");
    expect(card).toMatchObject({
      note: null,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      word: dictionaryEntry("serendipity"),
    });
    expect(Date.parse(card.dueAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(card.dueAt)).toBeLessThanOrEqual(Date.now() + 1000);
    expect(await db.select().from(words)).toHaveLength(1);
  });

  it("normalizes the term before looking it up", async () => {
    const { cookie } = await createSignedInUser();

    const card = await addCard("  Ice   Cream ", cookie);

    expect(lookupWordMock).toHaveBeenCalledWith("ice cream");
    expect(card.word.term).toBe("ice cream");
  });

  it("reuses the cached word instead of looking it up again", async () => {
    const first = await createSignedInUser("first@example.com");
    const second = await createSignedInUser("second@example.com");

    await addCard("serendipity", first.cookie);
    const card = await addCard("Serendipity", second.cookie);

    expect(lookupWordMock).toHaveBeenCalledTimes(1);
    expect(card.word.term).toBe("serendipity");
    expect(await db.select().from(words)).toHaveLength(1);
  });

  it("rejects a word that is already in the user's list", async () => {
    const { cookie } = await createSignedInUser();
    await addCard("serendipity", cookie);

    const response = await postJson("/cards", { term: "SERENDIPITY" }, cookie);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "This word is already in your list" });
    expect(await db.select().from(cards)).toHaveLength(1);
  });

  it("returns 404 and caches nothing when the dictionary has no entry", async () => {
    const { cookie } = await createSignedInUser();
    lookupWordMock.mockRejectedValue(new WordNotFoundError("xyzzyqq"));

    const response = await postJson("/cards", { term: "xyzzyqq" }, cookie);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Word not found" });
    expect(await db.select().from(words)).toHaveLength(0);
    expect(await db.select().from(cards)).toHaveLength(0);
  });

  it("returns 502 and logs the failure when the dictionary is unavailable", async () => {
    const { cookie } = await createSignedInUser();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    lookupWordMock.mockRejectedValue(new DictionaryUnavailableError("Could not reach the dictionary"));

    const response = await postJson("/cards", { term: "serendipity" }, cookie);

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "The dictionary is unavailable. Try again in a moment." });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Dictionary lookup failed for "serendipity": Could not reach the dictionary'),
      expect.anything(),
    );
    consoleError.mockRestore();
  });

  it("returns a generic 500 and logs unexpected errors", async () => {
    const { cookie } = await createSignedInUser();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    lookupWordMock.mockRejectedValue(new Error("boom"));

    const response = await postJson("/cards", { term: "serendipity" }, cookie);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Something went wrong. Please try again." });
    expect(consoleError).toHaveBeenCalledWith("Unhandled error on POST /cards", expect.any(Error));
    consoleError.mockRestore();
  });

  it("limits each user to 100 additions an hour", async () => {
    const { cookie } = await createSignedInUser();
    const other = await createSignedInUser("other@example.com");
    for (let attempt = 0; attempt < 100; attempt++) {
      // Invalid terms still count: the limit runs before validation, so no lookups are needed here.
      expect((await postJson("/cards", { term: "123" }, cookie)).status).toBe(400);
    }

    expect((await postJson("/cards", { term: "serendipity" }, cookie)).status).toBe(429);
    expect(lookupWordMock).not.toHaveBeenCalled();
    expect((await postJson("/cards", { term: "serendipity" }, other.cookie)).status).toBe(201);
  });

  it.each(["", "word123", "a".repeat(65)])("rejects the invalid term %j without a lookup", async (term) => {
    const { cookie } = await createSignedInUser();

    const response = await postJson("/cards", { term }, cookie);

    expect(response.status).toBe(400);
    expect(lookupWordMock).not.toHaveBeenCalled();
  });
});

describe("GET /cards", () => {
  it("lists only the user's own cards, newest first, with their words", async () => {
    const { cookie } = await createSignedInUser();
    const other = await createSignedInUser("other@example.com");
    await addCard("first", cookie);
    await addCard("second", cookie);
    await addCard("theirs", other.cookie);

    const response = await app.request("/cards", { headers: { Cookie: cookie } });

    expect(response.status).toBe(200);
    const list = cardListSchema.parse(await response.json());
    expect(list.map((card) => card.word.term)).toEqual(["second", "first"]);
  });

  it("returns an empty list for a new user", async () => {
    const { cookie } = await createSignedInUser();

    const response = await app.request("/cards", { headers: { Cookie: cookie } });

    expect(await response.json()).toEqual([]);
  });
});

describe("PATCH /cards/:id", () => {
  it("updates the note and returns the card", async () => {
    const { cookie } = await createSignedInUser();
    const card = await addCard("serendipity", cookie);

    const response = await jsonRequest("PATCH", `/cards/${card.id}`, { note: "  Heard it in a podcast  " }, cookie);

    expect(response.status).toBe(200);
    expect(cardSchema.parse(await response.json())).toMatchObject({
      id: card.id,
      note: "Heard it in a podcast",
      word: { term: "serendipity" },
    });
  });

  it("clears the note when it is empty", async () => {
    const { cookie } = await createSignedInUser();
    const card = await addCard("serendipity", cookie);
    await jsonRequest("PATCH", `/cards/${card.id}`, { note: "something" }, cookie);

    const response = await jsonRequest("PATCH", `/cards/${card.id}`, { note: "" }, cookie);

    expect(cardSchema.parse(await response.json()).note).toBeNull();
  });

  it("does not let a user edit another user's card", async () => {
    const owner = await createSignedInUser("owner@example.com");
    const intruder = await createSignedInUser("intruder@example.com");
    const card = await addCard("serendipity", owner.cookie);

    const response = await jsonRequest("PATCH", `/cards/${card.id}`, { note: "mine now" }, intruder.cookie);

    expect(response.status).toBe(404);
    const stored = await db.query.cards.findFirst({ where: eq(cards.id, card.id) });
    expect(stored?.note).toBeNull();
  });

  it("returns 404 for a card that doesn't exist", async () => {
    const { cookie } = await createSignedInUser();

    const response = await jsonRequest("PATCH", "/cards/00000000-0000-4000-8000-000000000000", { note: "x" }, cookie);

    expect(response.status).toBe(404);
  });

  it("returns 400 for an id that isn't a UUID", async () => {
    const { cookie } = await createSignedInUser();

    const response = await jsonRequest("PATCH", "/cards/not-a-uuid", { note: "x" }, cookie);

    expect(response.status).toBe(400);
  });

  it("rejects a note longer than 1000 characters", async () => {
    const { cookie } = await createSignedInUser();
    const card = await addCard("serendipity", cookie);

    const response = await jsonRequest("PATCH", `/cards/${card.id}`, { note: "a".repeat(1001) }, cookie);

    expect(response.status).toBe(400);
  });
});

describe("DELETE /cards/:id", () => {
  it("removes the card but keeps the cached word", async () => {
    const { cookie } = await createSignedInUser();
    const card = await addCard("serendipity", cookie);

    const response = await app.request(`/cards/${card.id}`, { method: "DELETE", headers: { Cookie: cookie } });

    expect(response.status).toBe(204);
    expect(await db.select().from(cards)).toHaveLength(0);
    expect(await db.select().from(words)).toHaveLength(1);
  });

  it("does not let a user delete another user's card", async () => {
    const owner = await createSignedInUser("owner@example.com");
    const intruder = await createSignedInUser("intruder@example.com");
    const card = await addCard("serendipity", owner.cookie);

    const response = await app.request(`/cards/${card.id}`, { method: "DELETE", headers: { Cookie: intruder.cookie } });

    expect(response.status).toBe(404);
    expect(await db.select().from(cards)).toHaveLength(1);
  });

  it("returns 404 for a card that doesn't exist", async () => {
    const { cookie } = await createSignedInUser();

    const response = await app.request("/cards/00000000-0000-4000-8000-000000000000", {
      method: "DELETE",
      headers: { Cookie: cookie },
    });

    expect(response.status).toBe(404);
  });
});
