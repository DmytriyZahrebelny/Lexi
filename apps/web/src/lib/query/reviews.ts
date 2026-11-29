import type { ReviewInput } from "@lexi/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchDueCards, submitReview } from "../api/reviews";
import { cardsQueryKey } from "./cards";
import { statsQueryKey } from "./stats";

export const dueCardsQueryKey = ["reviews", "due"] as const;

// A review session works from the due list as it was when the session started, so a background refetch
// mustn't reshuffle it mid-session (staleTime: Infinity). Dropping it once the review page unmounts
// (gcTime: 0) makes every visit start from a fresh list instead of one that includes cards already graded.
export function useDueCards() {
  return useQuery({
    queryKey: dueCardsQueryKey,
    queryFn: ({ signal }) => fetchDueCards(signal),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function useSubmitReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ReviewInput) => submitReview(input),
    // The card's schedule changed, so the words list and the dashboard stats are out of date.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: cardsQueryKey }),
        queryClient.invalidateQueries({ queryKey: statsQueryKey }),
      ]),
  });
}
