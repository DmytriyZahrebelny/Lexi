const MS_PER_DAY = 24 * 60 * 60 * 1000;

function previousDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Counts consecutive days with a review, ending today or yesterday (a streak survives until the end of the
 * day after the last review). Days are local calendar dates as "YYYY-MM-DD" strings, so no timezone math
 * happens here.
 */
export function computeStreak(reviewDays: Iterable<string>, today: string): number {
  const days = new Set(reviewDays);

  let day = days.has(today) ? today : previousDay(today);
  let streak = 0;
  while (days.has(day)) {
    streak += 1;
    day = previousDay(day);
  }
  return streak;
}
