import { statsSchema, type Stats } from "@lexi/shared";

import { apiRequest, decode } from "./http";

export async function fetchStats(signal?: AbortSignal): Promise<Stats> {
  const data = await apiRequest("/stats", { method: "GET", signal });
  return decode(statsSchema, data);
}
