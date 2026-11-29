import { useQuery } from "@tanstack/react-query";

import { fetchStats } from "../api/stats";

export const statsQueryKey = ["stats"] as const;

export function useStats() {
  return useQuery({
    queryKey: statsQueryKey,
    queryFn: ({ signal }) => fetchStats(signal),
  });
}
