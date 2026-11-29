import type { ReviewGrade } from "@lexi/shared";

export type CardSchedule = {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
};

export type ScheduledCard = CardSchedule & { dueAt: Date };

const MIN_EASE_FACTOR = 1.3;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// SM-2 recall quality (0–5) for each review button — decision D1 in docs/implementation-plan.md.
export const GRADE_QUALITY: Record<ReviewGrade, number> = {
  again: 1,
  hard: 3,
  good: 4,
  easy: 5,
};

/**
 * Computes a card's next schedule after a review, following SM-2:
 * a failed review (quality < 3) restarts the card at a 1-day interval;
 * a passing one steps through 1 day → 6 days → previous interval × ease factor.
 * The ease factor is adjusted on every review and never drops below 1.3.
 */
export function scheduleReview(card: CardSchedule, grade: ReviewGrade, now: Date): ScheduledCard {
  const quality = GRADE_QUALITY[grade];

  let intervalDays: number;
  let repetitions: number;
  if (quality < 3) {
    intervalDays = 1;
    repetitions = 0;
  } else {
    if (card.repetitions === 0) {
      intervalDays = 1;
    } else if (card.repetitions === 1) {
      intervalDays = 6;
    } else {
      intervalDays = Math.round(card.intervalDays * card.easeFactor);
    }
    repetitions = card.repetitions + 1;
  }

  const missed = 5 - quality;
  const adjustedEase = card.easeFactor + 0.1 - missed * (0.08 + missed * 0.02);
  // Every SM-2 adjustment is a whole number of hundredths; rounding stops float error from accumulating over reviews.
  const easeFactor = Math.max(MIN_EASE_FACTOR, Math.round(adjustedEase * 100) / 100);

  return {
    easeFactor,
    intervalDays,
    repetitions,
    dueAt: new Date(now.getTime() + intervalDays * MS_PER_DAY),
  };
}
