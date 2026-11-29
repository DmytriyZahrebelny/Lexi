import type { Card } from "@lexi/shared";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { addCard, deleteCard, fetchCards, updateCardNote } from "../../../../lib/api/cards";
import { HttpError } from "../../../../lib/api/http";
import { WordsPage } from "../page";

vi.mock("../../../../lib/api/cards", () => ({
  fetchCards: vi.fn(),
  addCard: vi.fn(),
  updateCardNote: vi.fn(),
  deleteCard: vi.fn(),
}));

function makeCard(term: string, overrides: Partial<Card> = {}): Card {
  return {
    id: `id-${term}`,
    note: null,
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    dueAt: "2026-06-01T09:00:00.000Z",
    createdAt: "2026-06-01T09:00:00.000Z",
    word: {
      term,
      partOfSpeech: "noun",
      definition: `The meaning of ${term}.`,
      example: null,
      audioUrl: null,
    },
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return render(<WordsPage />, { wrapper });
}

beforeEach(() => {
  vi.mocked(fetchCards).mockReset();
  vi.mocked(addCard).mockReset();
  vi.mocked(updateCardNote).mockReset();
  vi.mocked(deleteCard).mockReset();
});

describe("WordsPage", () => {
  describe("list", () => {
    it("shows each word with its part of speech, definition, example and note", async () => {
      vi.mocked(fetchCards).mockResolvedValue([
        makeCard("serendipity", {
          note: "Heard it in a podcast",
          word: {
            term: "serendipity",
            partOfSpeech: "noun",
            definition: "A happy accident.",
            example: "It was pure serendipity.",
            audioUrl: null,
          },
        }),
      ]);
      renderPage();

      const card = await screen.findByRole("article", { name: "serendipity" });
      expect(within(card).getByText("noun")).toBeInTheDocument();
      expect(within(card).getByText("A happy accident.")).toBeInTheDocument();
      expect(within(card).getByText("“It was pure serendipity.”")).toBeInTheDocument();
      expect(within(card).getByText("Heard it in a podcast")).toBeInTheDocument();
    });

    it("shows a hint when the list is empty", async () => {
      vi.mocked(fetchCards).mockResolvedValue([]);
      renderPage();

      expect(await screen.findByText(/no words yet/i)).toBeInTheDocument();
    });

    it("shows an error when the list can't be loaded", async () => {
      vi.mocked(fetchCards).mockRejectedValue(new HttpError(500, "Request failed with status 500."));
      renderPage();

      expect(await screen.findByRole("alert")).toHaveTextContent("Request failed with status 500.");
    });
  });

  describe("adding a word", () => {
    it("sends the normalized term, shows the new word first and clears the field", async () => {
      vi.mocked(fetchCards).mockResolvedValue([makeCard("hello")]);
      vi.mocked(addCard).mockResolvedValue(makeCard("serendipity"));
      const user = userEvent.setup();
      renderPage();
      await screen.findByRole("article", { name: "hello" });

      const input = screen.getByLabelText(/add a word/i);
      await user.type(input, "  Serendipity ");
      await user.click(screen.getByRole("button", { name: "Add" }));

      await waitFor(() => expect(addCard).toHaveBeenCalledWith({ term: "serendipity" }));
      const words = await screen.findAllByRole("article");
      expect(words.map((word) => word.getAttribute("aria-labelledby"))).toEqual(["word-id-serendipity", "word-id-hello"]);
      expect(input).toHaveValue("");
    });

    it("shows a validation error without calling the API", async () => {
      vi.mocked(fetchCards).mockResolvedValue([]);
      const user = userEvent.setup();
      renderPage();

      await user.type(screen.getByLabelText(/add a word/i), "word123");
      await user.click(screen.getByRole("button", { name: "Add" }));

      expect(await screen.findByText(/letters, spaces, hyphens or apostrophes/i)).toBeInTheDocument();
      expect(addCard).not.toHaveBeenCalled();
    });

    it("shows the server's error under the field and clears it once the user types again", async () => {
      vi.mocked(fetchCards).mockResolvedValue([]);
      vi.mocked(addCard).mockRejectedValue(new HttpError(404, "Word not found"));
      const user = userEvent.setup();
      renderPage();

      const input = screen.getByLabelText(/add a word/i);
      await user.type(input, "xyzzyqq");
      await user.click(screen.getByRole("button", { name: "Add" }));

      expect(await screen.findByText("Word not found")).toBeInTheDocument();
      expect(input).toHaveValue("xyzzyqq");

      await user.type(input, "x");
      expect(screen.queryByText("Word not found")).not.toBeInTheDocument();
    });
  });

  describe("notes", () => {
    it("adds a note to a word", async () => {
      vi.mocked(fetchCards).mockResolvedValue([makeCard("serendipity")]);
      vi.mocked(updateCardNote).mockResolvedValue(makeCard("serendipity", { note: "From a podcast" }));
      const user = userEvent.setup();
      renderPage();

      const card = await screen.findByRole("article", { name: "serendipity" });
      await user.click(within(card).getByRole("button", { name: "Add note" }));
      await user.type(within(card).getByLabelText("Note"), "From a podcast");
      await user.click(within(card).getByRole("button", { name: "Save note" }));

      expect(updateCardNote).toHaveBeenCalledWith("id-serendipity", { note: "From a podcast" });
      expect(await within(card).findByText("From a podcast")).toBeInTheDocument();
      expect(within(card).queryByLabelText("Note")).not.toBeInTheDocument();
    });

    it("keeps the editor open and shows the error when saving fails", async () => {
      vi.mocked(fetchCards).mockResolvedValue([makeCard("serendipity")]);
      vi.mocked(updateCardNote).mockRejectedValue(new HttpError(500, "Request failed with status 500."));
      const user = userEvent.setup();
      renderPage();

      const card = await screen.findByRole("article", { name: "serendipity" });
      await user.click(within(card).getByRole("button", { name: "Add note" }));
      await user.type(within(card).getByLabelText("Note"), "From a podcast");
      await user.click(within(card).getByRole("button", { name: "Save note" }));

      expect(await within(card).findByText("Request failed with status 500.")).toBeInTheDocument();
      expect(within(card).getByLabelText("Note")).toHaveValue("From a podcast");
    });
  });

  describe("removing a word", () => {
    it("asks for confirmation, then removes the word from the list", async () => {
      vi.mocked(fetchCards).mockResolvedValue([makeCard("serendipity"), makeCard("hello")]);
      vi.mocked(deleteCard).mockResolvedValue();
      const user = userEvent.setup();
      renderPage();

      const card = await screen.findByRole("article", { name: "serendipity" });
      await user.click(within(card).getByRole("button", { name: "Remove" }));
      const dialog = await screen.findByRole("dialog", { name: "Remove “serendipity”?" });
      await user.click(within(dialog).getByRole("button", { name: "Remove" }));

      expect(deleteCard).toHaveBeenCalledWith("id-serendipity");
      await waitFor(() => expect(screen.queryByRole("article", { name: "serendipity" })).not.toBeInTheDocument());
      expect(screen.getByRole("article", { name: "hello" })).toBeInTheDocument();
    });

    it("does nothing when the confirmation is cancelled", async () => {
      vi.mocked(fetchCards).mockResolvedValue([makeCard("serendipity")]);
      const user = userEvent.setup();
      renderPage();

      const card = await screen.findByRole("article", { name: "serendipity" });
      await user.click(within(card).getByRole("button", { name: "Remove" }));
      const dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

      expect(deleteCard).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(screen.getByRole("article", { name: "serendipity" })).toBeInTheDocument();
    });
  });
});
