import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DictionaryUnavailableError, lookupWord, WordNotFoundError } from "../dictionary";

// Real responses from api.dictionaryapi.dev (Wiktionary content, CC BY-SA 3.0).
function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/dictionary-${name}.json`, import.meta.url), "utf8"));
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function oneMeaning(definitions: { definition: string; example?: string }[], phonetics: { audio?: string }[] = []) {
  return [{ word: "test", phonetics, meanings: [{ partOfSpeech: "noun", definitions }] }];
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("lookupWord", () => {
  describe("request", () => {
    it("requests the URL-encoded term with a timeout signal", async () => {
      fetchMock.mockResolvedValue(jsonResponse(loadFixture("hello")));

      await lookupWord("ice cream");

      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toBe("https://api.dictionaryapi.dev/api/v2/entries/en/ice%20cream");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    });
  });

  describe("picking what to store", () => {
    it("takes the first meaning's first definition and the first audio URL", async () => {
      fetchMock.mockResolvedValue(jsonResponse(loadFixture("hello")));

      await expect(lookupWord("hello")).resolves.toEqual({
        term: "hello",
        partOfSpeech: "noun",
        definition: '"Hello!" or an equivalent greeting.',
        example: null,
        audioUrl: "https://api.dictionaryapi.dev/media/pronunciations/en/hello-au.mp3",
      });
    });

    it("uses the first entry when the word has several", async () => {
      fetchMock.mockResolvedValue(jsonResponse(loadFixture("bank")));

      const entry = await lookupWord("bank");

      expect(entry.partOfSpeech).toBe("noun");
      expect(entry.definition).toMatch(/^An institution where one can place and borrow money/);
      expect(entry.audioUrl).toBe("https://api.dictionaryapi.dev/media/pronunciations/en/bank-us.mp3");
    });

    it("uses the chosen definition's own example", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          oneMeaning([
            { definition: "First sense.", example: "First example." },
            { definition: "Second sense.", example: "Second example." },
          ]),
        ),
      );

      expect((await lookupWord("test")).example).toBe("First example.");
    });

    it("leaves the example empty rather than borrowing one from another sense", async () => {
      // bank's first definition has no example; later noun senses ("blood bank; ...") and its verbs do.
      fetchMock.mockResolvedValue(jsonResponse(loadFixture("bank")));

      expect((await lookupWord("bank")).example).toBeNull();
    });

    it("skips meanings whose definitions are all blank", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          {
            phonetics: [],
            meanings: [
              { partOfSpeech: "noun", definitions: [{ definition: "  " }] },
              { partOfSpeech: "verb", definitions: [{ definition: "To test something." }] },
            ],
          },
        ]),
      );

      expect(await lookupWord("test")).toMatchObject({ partOfSpeech: "verb", definition: "To test something." });
    });
  });

  describe("audio", () => {
    it("is null when no phonetic has audio", async () => {
      const response = loadFixture("serendipity") as { phonetics: { audio?: string }[] }[];
      for (const entry of response) {
        for (const phonetic of entry.phonetics) {
          phonetic.audio = "";
        }
      }
      fetchMock.mockResolvedValue(jsonResponse(response));

      expect((await lookupWord("serendipity")).audioUrl).toBeNull();
    });

    it("skips empty audio values and takes the next one", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(oneMeaning([{ definition: "A sense." }], [{ audio: "" }, {}, { audio: "https://example.com/a.mp3" }])),
      );

      expect((await lookupWord("test")).audioUrl).toBe("https://example.com/a.mp3");
    });

    it("turns a protocol-relative URL into https", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(oneMeaning([{ definition: "A sense." }], [{ audio: "//ssl.gstatic.com/dictionary/static/sounds/a.mp3" }])),
      );

      expect((await lookupWord("test")).audioUrl).toBe("https://ssl.gstatic.com/dictionary/static/sounds/a.mp3");
    });

    it("ignores audio values that aren't http(s) URLs", async () => {
      fetchMock.mockResolvedValue(jsonResponse(oneMeaning([{ definition: "A sense." }], [{ audio: "javascript:alert(1)" }])));

      expect((await lookupWord("test")).audioUrl).toBeNull();
    });
  });

  describe("word not found", () => {
    it("throws WordNotFoundError on a 404", async () => {
      fetchMock.mockResolvedValue(jsonResponse(loadFixture("not-found"), 404));

      await expect(lookupWord("xyzzyqq")).rejects.toBeInstanceOf(WordNotFoundError);
    });

    it("throws WordNotFoundError when no meaning has a definition", async () => {
      fetchMock.mockResolvedValue(jsonResponse([{ phonetics: [], meanings: [] }]));

      await expect(lookupWord("test")).rejects.toBeInstanceOf(WordNotFoundError);
    });
  });

  describe("dictionary unavailable", () => {
    it.each([500, 503, 429])("throws DictionaryUnavailableError on a %s response", async (status) => {
      fetchMock.mockResolvedValue(jsonResponse({ error: "nope" }, status));

      await expect(lookupWord("hello")).rejects.toBeInstanceOf(DictionaryUnavailableError);
    });

    it("throws DictionaryUnavailableError when the network request fails", async () => {
      fetchMock.mockRejectedValue(new TypeError("fetch failed"));

      await expect(lookupWord("hello")).rejects.toBeInstanceOf(DictionaryUnavailableError);
    });

    it("throws DictionaryUnavailableError when the request times out", async () => {
      fetchMock.mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError"));

      await expect(lookupWord("hello")).rejects.toBeInstanceOf(DictionaryUnavailableError);
    });

    it("throws DictionaryUnavailableError on a body that isn't JSON", async () => {
      fetchMock.mockResolvedValue(new Response("<html>Bad gateway</html>", { status: 200 }));

      await expect(lookupWord("hello")).rejects.toBeInstanceOf(DictionaryUnavailableError);
    });

    it("throws DictionaryUnavailableError on JSON of an unexpected shape", async () => {
      fetchMock.mockResolvedValue(jsonResponse({ word: "hello" }));

      await expect(lookupWord("hello")).rejects.toBeInstanceOf(DictionaryUnavailableError);
    });
  });
});
