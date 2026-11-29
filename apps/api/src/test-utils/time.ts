export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export function offset(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}

// Tokyo is UTC+9 all year (no daylight saving), so its local midnight can be computed exactly. Tokyo midnight
// is always 15:00 UTC, so tests built on it fail if code uses UTC days instead of the user's timezone.
export function tokyoMidnightToday(): Date {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date());
  const [year, month, day] = today.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day) - 9 * HOUR_MS);
}
