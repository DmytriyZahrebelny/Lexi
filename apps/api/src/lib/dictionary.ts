import { z } from "zod";

// Free Dictionary API — decision D7 in docs/implementation-plan.md.
const DICTIONARY_API_URL = "https://api.dictionaryapi.dev/api/v2/entries/en";
const LOOKUP_TIMEOUT_MS = 5000;

export type DictionaryEntry = {
  term: string;
  partOfSpeech: string;
  definition: string;
  example: string | null;
  audioUrl: string | null;
};

export class WordNotFoundError extends Error {
  readonly name = "WordNotFoundError";

  constructor(readonly term: string) {
    super(`No dictionary entry found for "${term}"`);
  }
}

export class DictionaryUnavailableError extends Error {
  readonly name = "DictionaryUnavailableError";

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

// Only the fields we use; the API returns more, which zod strips.
const responseSchema = z.array(
  z.object({
    phonetics: z.array(z.object({ audio: z.string().optional() })).default([]),
    meanings: z.array(
      z.object({
        partOfSpeech: z.string(),
        definitions: z.array(z.object({ definition: z.string(), example: z.string().optional() })),
      }),
    ),
  }),
);
type DictionaryResponse = z.infer<typeof responseSchema>;

/**
 * Looks up `term` and picks one meaning to store (decision D4).
 * `term` is echoed back unchanged, so callers should pass it already normalized.
 */
export async function lookupWord(term: string): Promise<DictionaryEntry> {
  const body = await fetchEntries(term);

  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) {
    throw new DictionaryUnavailableError("Dictionary returned an unexpected response", { cause: parsed.error });
  }

  const entry = pickEntry(term, parsed.data);
  if (!entry) {
    throw new WordNotFoundError(term);
  }
  return entry;
}

async function fetchEntries(term: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${DICTIONARY_API_URL}/${encodeURIComponent(term)}`, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new DictionaryUnavailableError("Could not reach the dictionary", { cause });
  }

  if (response.status === 404) {
    throw new WordNotFoundError(term);
  }
  if (!response.ok) {
    throw new DictionaryUnavailableError(`Dictionary responded with status ${response.status}`);
  }

  try {
    return await response.json();
  } catch (cause) {
    throw new DictionaryUnavailableError("Dictionary returned invalid JSON", { cause });
  }
}

function pickEntry(term: string, entries: DictionaryResponse): DictionaryEntry | null {
  const meanings = entries.flatMap((entry) => entry.meanings);
  const meaning = meanings.find((candidate) => candidate.definitions.some((d) => d.definition.trim()));
  if (!meaning) {
    return null;
  }

  const chosen = meaning.definitions.find((d) => d.definition.trim())!;
  // Only the chosen definition's own example: one borrowed from another sense wouldn't illustrate it.
  const example = chosen.example?.trim() || null;

  const audioUrl =
    entries
      .flatMap((entry) => entry.phonetics)
      .map((phonetic) => normalizeAudioUrl(phonetic.audio))
      .find((url) => url !== null) ?? null;

  return {
    term,
    partOfSpeech: meaning.partOfSpeech,
    definition: chosen.definition.trim(),
    example,
    audioUrl,
  };
}

function normalizeAudioUrl(audio: string | undefined): string | null {
  const trimmed = audio?.trim();
  if (!trimmed) {
    return null;
  }
  // Older entries use protocol-relative URLs (//ssl.gstatic.com/...).
  const url = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  return /^https?:\/\//.test(url) ? url : null;
}
