import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

// Helpers for the user's local calendar day (decision D3). `timezone` is an IANA zone name, either a bound
// value or a column such as `users.timezone`.

/**
 * The instant the user's current local day ends. `AT TIME ZONE` turns now() into local wall-clock time;
 * truncating that to the day, adding a calendar day and converting back stays correct on days with a
 * daylight-saving change.
 */
export function endOfLocalToday(timezone: string | SQLWrapper): SQL {
  return sql`((date_trunc('day', now() AT TIME ZONE ${timezone}) + interval '1 day') AT TIME ZONE ${timezone})`;
}

/** The local calendar date of `instant` (a timestamptz expression) as "YYYY-MM-DD". */
export function localDate(instant: SQLWrapper, timezone: string | SQLWrapper): SQL<string> {
  return sql<string>`to_char(${instant} AT TIME ZONE ${timezone}, 'YYYY-MM-DD')`;
}
