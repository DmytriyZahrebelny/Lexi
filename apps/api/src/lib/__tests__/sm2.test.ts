import type { ReviewGrade } from "@lexi/shared";
import { describe, expect, it } from "vitest";

import { scheduleReview, type CardSchedule } from "../sm2";

const NEW_CARD: CardSchedule = { easeFactor: 2.5, intervalDays: 0, repetitions: 0 };
const NOW = new Date("2026-06-01T09:00:00.000Z");

function reviewSequence(grades: ReviewGrade[], card: CardSchedule = NEW_CARD): CardSchedule {
  return grades.reduce<CardSchedule>((current, grade) => {
    const { easeFactor, intervalDays, repetitions } = scheduleReview(current, grade, NOW);
    return { easeFactor, intervalDays, repetitions };
  }, card);
}

describe("scheduleReview", () => {
  describe("passing reviews", () => {
    it("steps a new card through 1 day, 6 days, then interval × ease factor", () => {
      expect(reviewSequence(["good"])).toEqual({ easeFactor: 2.5, intervalDays: 1, repetitions: 1 });
      expect(reviewSequence(["good", "good"])).toEqual({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 });
      expect(reviewSequence(["good", "good", "good"])).toEqual({ easeFactor: 2.5, intervalDays: 15, repetitions: 3 });
    });

    it("rounds the multiplied interval to whole days", () => {
      // 15 × 2.5 = 37.5
      expect(reviewSequence(["good", "good", "good", "good"]).intervalDays).toBe(38);
    });

    it("grows the interval using the ease factor from before this review", () => {
      const card: CardSchedule = { easeFactor: 2.5, intervalDays: 6, repetitions: 2 };

      const next = scheduleReview(card, "hard", NOW);

      expect(next.intervalDays).toBe(15);
      expect(next.easeFactor).toBe(2.36);
    });

    it("treats Hard as a pass", () => {
      expect(reviewSequence(["hard"])).toMatchObject({ intervalDays: 1, repetitions: 1 });
    });
  });

  describe("ease factor", () => {
    it.each<[ReviewGrade, number]>([
      ["easy", 2.6],
      ["good", 2.5],
      ["hard", 2.36],
      ["again", 1.96],
    ])("%s moves it from 2.5 to %s", (grade, expected) => {
      expect(scheduleReview(NEW_CARD, grade, NOW).easeFactor).toBe(expected);
    });

    it("never drops below 1.3", () => {
      expect(reviewSequence(["again"]).easeFactor).toBe(1.96);
      expect(reviewSequence(["again", "again"]).easeFactor).toBe(1.42);
      expect(reviewSequence(["again", "again", "again"]).easeFactor).toBe(1.3);
      expect(reviewSequence(["again", "again", "again", "again"]).easeFactor).toBe(1.3);
    });

    it("lifts a stored value below the minimum back to 1.3", () => {
      expect(scheduleReview({ ...NEW_CARD, easeFactor: 1.2 }, "good", NOW).easeFactor).toBe(1.3);
    });

    it("stays exact over many reviews instead of drifting with float error", () => {
      expect(reviewSequence(["hard", "hard", "hard", "easy", "hard"]).easeFactor).toBe(2.04);
    });
  });

  describe("failed reviews", () => {
    it("restarts a mature card at a 1-day interval", () => {
      const mature: CardSchedule = { easeFactor: 2.5, intervalDays: 38, repetitions: 4 };

      expect(scheduleReview(mature, "again", NOW)).toMatchObject({ intervalDays: 1, repetitions: 0, easeFactor: 1.96 });
    });

    it("relearns from the first step, keeping the lowered ease factor", () => {
      const mature: CardSchedule = { easeFactor: 2.5, intervalDays: 38, repetitions: 4 };

      expect(reviewSequence(["again", "good", "good"], mature)).toEqual({
        easeFactor: 1.96,
        intervalDays: 6,
        repetitions: 2,
      });
    });
  });

  describe("due date", () => {
    it("is the new interval in days after the review time", () => {
      const card: CardSchedule = { easeFactor: 2.5, intervalDays: 6, repetitions: 2 };

      expect(scheduleReview(card, "good", NOW).dueAt).toEqual(new Date("2026-06-16T09:00:00.000Z"));
    });

    it("adds exact 24-hour days across a daylight-saving change", () => {
      // Most of Europe moves its clocks forward on 2026-03-29.
      const beforeChange = new Date("2026-03-28T12:00:00.000Z");

      expect(scheduleReview(NEW_CARD, "good", beforeChange).dueAt).toEqual(new Date("2026-03-29T12:00:00.000Z"));
    });
  });

  it("does not modify the card it is given", () => {
    const card: CardSchedule = { easeFactor: 2.5, intervalDays: 6, repetitions: 2 };

    scheduleReview(card, "again", NOW);

    expect(card).toEqual({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 });
  });
});
