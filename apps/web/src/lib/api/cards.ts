import { cardListSchema, cardSchema, type AddCardInput, type Card, type UpdateCardInput } from "@lexi/shared";

import { apiRequest, decode } from "./http";

export async function fetchCards(signal?: AbortSignal): Promise<Card[]> {
  const data = await apiRequest("/cards", { method: "GET", signal });
  return decode(cardListSchema, data);
}

export async function addCard(input: AddCardInput): Promise<Card> {
  const data = await apiRequest("/cards", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return decode(cardSchema, data);
}

export async function updateCardNote(id: string, input: UpdateCardInput): Promise<Card> {
  const data = await apiRequest(`/cards/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return decode(cardSchema, data);
}

export async function deleteCard(id: string): Promise<void> {
  await apiRequest(`/cards/${encodeURIComponent(id)}`, { method: "DELETE" });
}
