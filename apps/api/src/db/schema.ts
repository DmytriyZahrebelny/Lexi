import { relations, sql } from "drizzle-orm";
import { check, index, integer, pgTable, real, smallint, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  // IANA zone name; decides where "today" starts and ends for due counts and streaks.
  timezone: text("timezone").notNull().default("UTC"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Shared cache of dictionary lookups: one row per term across all users.
export const words = pgTable("words", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Normalized: trimmed and lowercased.
  term: text("term").notNull().unique(),
  partOfSpeech: text("part_of_speech").notNull(),
  definition: text("definition").notNull(),
  example: text("example"),
  audioUrl: text("audio_url"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

// A word in one user's list, with its SM-2 schedule.
export const cards = pgTable(
  "cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    wordId: uuid("word_id")
      .notNull()
      .references(() => words.id),
    note: text("note"),
    easeFactor: real("ease_factor").notNull().default(2.5),
    intervalDays: integer("interval_days").notNull().default(0),
    // Consecutive passing reviews; reset to 0 on a failed review.
    repetitions: integer("repetitions").notNull().default(0),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("cards_user_id_word_id_unique").on(table.userId, table.wordId),
    index("cards_user_id_due_at_idx").on(table.userId, table.dueAt),
  ],
);

// Append-only log of graded reviews, used for streaks and future stats.
export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    // Denormalized from the card so per-user stats don't need a join.
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // SM-2 recall grade, 0–5.
    grade: smallint("grade").notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("reviews_user_id_reviewed_at_idx").on(table.userId, table.reviewedAt),
    check("reviews_grade_range", sql`${table.grade} BETWEEN 0 AND 5`),
  ],
);

export const usersRelations = relations(users, ({ many }) => ({
  cards: many(cards),
  reviews: many(reviews),
}));

export const wordsRelations = relations(words, ({ many }) => ({
  cards: many(cards),
}));

export const cardsRelations = relations(cards, ({ one, many }) => ({
  user: one(users, { fields: [cards.userId], references: [users.id] }),
  word: one(words, { fields: [cards.wordId], references: [words.id] }),
  reviews: many(reviews),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  card: one(cards, { fields: [reviews.cardId], references: [cards.id] }),
  user: one(users, { fields: [reviews.userId], references: [users.id] }),
}));
