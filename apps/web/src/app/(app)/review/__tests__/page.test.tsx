import type { Card } from "@lexi/shared";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError } from "../../../../lib/api/http";
import { fetchDueCards, submitReview } from "../../../../lib/api/reviews";
import { ReviewPage } from "../page";

vi.mock("../../../../lib/api/reviews", () => ({
  fetchDueCards: vi.fn(),
  submitReview: vi.fn(),
}));

function makeCard(term: string, word: Partial<Card["word"]> = {}, overrides: Partial<Card> = {}): Card {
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
      ...word,
    },
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return render(<ReviewPage />, { wrapper });
}

function currentCard() {
  return screen.getByRole("region", { name: "Current card" });
}

async function showAnswer(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Show answer" }));
}

beforeEach(() => {
  vi.mocked(fetchDueCards).mockReset();
  vi.mocked(submitReview).mockReset();
  vi.mocked(submitReview).mockImplementation(async ({ cardId }) => makeCard(cardId.replace("id-", "")));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ReviewPage", () => {
  it("says there is nothing to review when no cards are due today", async () => {
    vi.mocked(fetchDueCards).mockResolvedValue([]);
    renderPage();

    expect(await screen.findByRole("heading", { name: "Nothing left to review today" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add words" })).toHaveAttribute("href", "/words");
  });

  it("shows an error when the due list can't be loaded", async () => {
    vi.mocked(fetchDueCards).mockRejectedValue(new HttpError(500, "Request failed with status 500."));
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("Request failed with status 500.");
  });

  it("shows only the word until the answer is revealed", async () => {
    vi.mocked(fetchDueCards).mockResolvedValue([
      makeCard("serendipity", { definition: "A happy accident.", example: "Pure serendipity." }, { note: "From a podcast" }),
    ]);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("heading", { name: "serendipity" })).toBeInTheDocument();
    expect(screen.queryByText("A happy accident.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Good" })).not.toBeInTheDocument();

    await showAnswer(user);

    const card = currentCard();
    expect(within(card).getByText("noun")).toBeInTheDocument();
    expect(within(card).getByText("A happy accident.")).toBeInTheDocument();
    expect(within(card).getByText("“Pure serendipity.”")).toBeInTheDocument();
    expect(within(card).getByText("From a podcast")).toBeInTheDocument();
  });

  it("submits the grade and moves on to the next card", async () => {
    vi.mocked(fetchDueCards).mockResolvedValue([makeCard("first"), makeCard("second")]);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("2 left")).toBeInTheDocument();
    await showAnswer(user);
    await user.click(screen.getByRole("button", { name: "Good" }));

    expect(submitReview).toHaveBeenCalledWith({ cardId: "id-first", grade: "good" });
    expect(await screen.findByRole("heading", { name: "second" })).toBeInTheDocument();
    expect(screen.getByText("1 left")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show answer" })).toBeInTheDocument();
  });

  it("brings an Again card back at the end of the session without grading it twice", async () => {
    vi.mocked(fetchDueCards).mockResolvedValue([makeCard("first"), makeCard("second")]);
    const user = userEvent.setup();
    renderPage();

    await showAnswer(user);
    await user.click(screen.getByRole("button", { name: "Again" }));
    expect(await screen.findByRole("heading", { name: "second" })).toBeInTheDocument();
    expect(screen.getByText("2 left")).toBeInTheDocument();

    await showAnswer(user);
    await user.click(screen.getByRole("button", { name: "Good" }));
    expect(await screen.findByRole("heading", { name: "first" })).toBeInTheDocument();

    await showAnswer(user);
    await user.click(screen.getByRole("button", { name: "Good" }));

    expect(await screen.findByRole("heading", { name: "Session complete" })).toBeInTheDocument();
    expect(screen.getByText("You reviewed 2 words.")).toBeInTheDocument();
    expect(vi.mocked(submitReview).mock.calls.map(([input]) => input)).toEqual([
      { cardId: "id-first", grade: "again" },
      { cardId: "id-second", grade: "good" },
    ]);
  });

  it("keeps the card and shows the error when grading fails", async () => {
    vi.mocked(fetchDueCards).mockResolvedValue([makeCard("serendipity")]);
    vi.mocked(submitReview).mockRejectedValue(new HttpError(500, "Request failed with status 500."));
    const user = userEvent.setup();
    renderPage();

    await showAnswer(user);
    await user.click(screen.getByRole("button", { name: "Easy" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Request failed with status 500.");
    expect(screen.getByRole("heading", { name: "serendipity" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Easy" })).toBeEnabled();
  });

  it("skips a card the server says is no longer due", async () => {
    vi.mocked(fetchDueCards).mockResolvedValue([makeCard("first"), makeCard("second")]);
    vi.mocked(submitReview).mockRejectedValueOnce(new HttpError(409, "This card isn't due for review yet"));
    const user = userEvent.setup();
    renderPage();

    await showAnswer(user);
    await user.click(screen.getByRole("button", { name: "Good" }));

    expect(await screen.findByRole("heading", { name: "second" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("offers to check for more cards when the session is complete", async () => {
    vi.mocked(fetchDueCards).mockResolvedValueOnce([makeCard("first")]).mockResolvedValueOnce([makeCard("later")]);
    const user = userEvent.setup();
    renderPage();

    await showAnswer(user);
    await user.click(screen.getByRole("button", { name: "Good" }));
    expect(await screen.findByText("You reviewed 1 word.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute("href", "/");

    await user.click(screen.getByRole("button", { name: "Check for more" }));

    expect(await screen.findByRole("heading", { name: "later" })).toBeInTheDocument();
  });

  describe("keyboard", () => {
    it("reveals with Space and grades with 1–4", async () => {
      vi.mocked(fetchDueCards).mockResolvedValue([makeCard("first"), makeCard("second")]);
      const user = userEvent.setup();
      renderPage();
      await screen.findByRole("heading", { name: "first" });

      await user.keyboard(" ");
      expect(within(currentCard()).getByText("The meaning of first.")).toBeInTheDocument();

      await user.keyboard("2");
      expect(submitReview).toHaveBeenCalledWith({ cardId: "id-first", grade: "hard" });
      expect(await screen.findByRole("heading", { name: "second" })).toBeInTheDocument();
    });

    it("ignores grade keys before the answer is shown", async () => {
      vi.mocked(fetchDueCards).mockResolvedValue([makeCard("first")]);
      const user = userEvent.setup();
      renderPage();
      await screen.findByRole("heading", { name: "first" });

      await user.keyboard("4");

      expect(submitReview).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Show answer" })).toBeInTheDocument();
    });
  });

  describe("audio", () => {
    it("plays the pronunciation when the word has audio", async () => {
      const play = vi.fn().mockResolvedValue(undefined);
      const AudioMock = vi.fn(function (this: { play: typeof play }) {
        this.play = play;
      });
      vi.stubGlobal("Audio", AudioMock);
      vi.mocked(fetchDueCards).mockResolvedValue([makeCard("serendipity", { audioUrl: "https://example.com/s.mp3" })]);
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Play pronunciation of serendipity" }));

      expect(AudioMock).toHaveBeenCalledWith("https://example.com/s.mp3");
      expect(play).toHaveBeenCalled();
    });

    it("has no play button when the word has no audio", async () => {
      vi.mocked(fetchDueCards).mockResolvedValue([makeCard("serendipity")]);
      renderPage();

      await screen.findByRole("heading", { name: "serendipity" });

      expect(screen.queryByRole("button", { name: /play pronunciation/i })).not.toBeInTheDocument();
    });

    it("logs instead of crashing when playback fails", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.stubGlobal(
        "Audio",
        vi.fn(function (this: { play: () => Promise<void> }) {
          this.play = () => Promise.reject(new Error("NotAllowedError"));
        }),
      );
      vi.mocked(fetchDueCards).mockResolvedValue([makeCard("serendipity", { audioUrl: "https://example.com/s.mp3" })]);
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Play pronunciation of serendipity" }));

      await waitFor(() => expect(warn).toHaveBeenCalled());
      expect(screen.getByRole("heading", { name: "serendipity" })).toBeInTheDocument();
      warn.mockRestore();
    });
  });
});
