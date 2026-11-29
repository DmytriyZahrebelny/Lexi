import type { Card } from "@lexi/shared";

import type { cards, words } from "../db/schema";

export type CardRow = typeof cards.$inferSelect;
export type WordRow = typeof words.$inferSelect;

// Serializes a card and its word into the shared `Card` response shape.
export function toCard(card: CardRow, word: WordRow): Card {
  return {
    id: card.id,
    note: card.note,
    easeFactor: card.easeFactor,
    intervalDays: card.intervalDays,
    repetitions: card.repetitions,
    dueAt: card.dueAt.toISOString(),
    createdAt: card.createdAt.toISOString(),
    word: {
      term: word.term,
      partOfSpeech: word.partOfSpeech,
      definition: word.definition,
      example: word.example,
      audioUrl: word.audioUrl,
    },
  };
}
