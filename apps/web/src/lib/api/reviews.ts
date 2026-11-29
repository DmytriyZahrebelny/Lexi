import { cardListSchema, cardSchema, type Card, type ReviewInput } from "@lexi/shared";

import { apiRequest, decode } from "./http";

export async function fetchDueCards(signal?: AbortSignal): Promise<Card[]> {
  const data = await apiRequest("/reviews/due", { method: "GET", signal });
  return decode(cardListSchema, data);
}

export async function submitReview(input: ReviewInput): Promise<Card> {
  const data = await apiRequest("/reviews", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return decode(cardSchema, data);
}
