import type { AddCardInput, Card } from "@lexi/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { addCard, deleteCard, fetchCards, updateCardNote } from "../api/cards";
import { statsQueryKey } from "./stats";

export const cardsQueryKey = ["cards"] as const;

export function useCards() {
  return useQuery({
    queryKey: cardsQueryKey,
    queryFn: ({ signal }) => fetchCards(signal),
  });
}

// Mutations patch the cached list with the server's response instead of refetching it.
function updateCachedCards(queryClient: QueryClient, update: (cards: Card[]) => Card[]) {
  queryClient.setQueryData<Card[]>(cardsQueryKey, (cards) => (cards ? update(cards) : cards));
}

export function useAddCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AddCardInput) => addCard(input),
    onSuccess: (card) => {
      updateCachedCards(queryClient, (cards) => [card, ...cards]);
      return queryClient.invalidateQueries({ queryKey: statsQueryKey });
    },
  });
}

export function useUpdateCardNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string | null }) => updateCardNote(id, { note }),
    onSuccess: (updated) =>
      updateCachedCards(queryClient, (cards) => cards.map((card) => (card.id === updated.id ? updated : card))),
  });
}

export function useDeleteCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteCard(id),
    onSuccess: (_, id) => {
      updateCachedCards(queryClient, (cards) => cards.filter((card) => card.id !== id));
      return queryClient.invalidateQueries({ queryKey: statsQueryKey });
    },
  });
}
