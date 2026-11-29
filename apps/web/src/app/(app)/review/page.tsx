"use client";

import type { Card, ReviewGrade } from "@lexi/shared";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  Card as MuiCard,
  CardContent,
  Stack,
  SvgIcon,
  Typography,
} from "@mui/material";
import Link from "next/link";
import { useEffect, useState } from "react";

import { HttpError } from "../../../lib/api/http";
import { getErrorMessage } from "../../../lib/errors";
import { useDueCards, useSubmitReview } from "../../../lib/query/reviews";

const GRADE_BUTTONS: { grade: ReviewGrade; label: string; shortcut: string; color: "error" | "warning" | "primary" | "success" }[] = [
  { grade: "again", label: "Again", shortcut: "1", color: "error" },
  { grade: "hard", label: "Hard", shortcut: "2", color: "warning" },
  { grade: "good", label: "Good", shortcut: "3", color: "primary" },
  { grade: "easy", label: "Easy", shortcut: "4", color: "success" },
];

export function ReviewPage() {
  const dueCards = useDueCards();

  if (dueCards.isPending) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", pt: 8 }}>
        <CircularProgress aria-label="Loading your review" />
      </Box>
    );
  }

  if (dueCards.isError) {
    return (
      <Box sx={{ maxWidth: 560, mx: "auto", pt: 4, px: 2 }}>
        <Alert severity="error">{getErrorMessage(dueCards.error)}</Alert>
      </Box>
    );
  }

  // A refetch ("Check for more") starts a fresh session from the new due list.
  return (
    <ReviewSession
      key={dueCards.dataUpdatedAt}
      cards={dueCards.data}
      onCheckForMore={() => dueCards.refetch()}
      isCheckingForMore={dueCards.isFetching}
    />
  );
}

type QueuedCard = {
  card: Card;
  // Already graded this session: it came back after Again, so it is practised again but not re-graded (decision D6).
  graded: boolean;
};

function ReviewSession({
  cards,
  onCheckForMore,
  isCheckingForMore,
}: {
  cards: Card[];
  onCheckForMore: () => void;
  isCheckingForMore: boolean;
}) {
  const submitReview = useSubmitReview();
  const [queue, setQueue] = useState<QueuedCard[]>(() => cards.map((card) => ({ card, graded: false })));
  const [isRevealed, setIsRevealed] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const current = queue[0];

  function advance({ again, graded }: { again: boolean; graded: boolean }) {
    setQueue(([first, ...rest]) => (again && first ? [...rest, { card: first.card, graded: graded || first.graded }] : rest));
    setIsRevealed(false);
    submitReview.reset();
  }

  function grade(value: ReviewGrade) {
    if (!current || submitReview.isPending) {
      return;
    }
    const again = value === "again";
    if (current.graded) {
      advance({ again, graded: true });
      return;
    }
    submitReview.mutate(
      { cardId: current.card.id, grade: value },
      {
        onSuccess: () => {
          setReviewedCount((count) => count + 1);
          advance({ again, graded: true });
        },
        onError: (error) => {
          // 409: no longer due, e.g. already graded in another tab. Nothing to do but move on.
          if (error instanceof HttpError && error.status === 409) {
            advance({ again: false, graded: true });
          }
        },
      },
    );
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || isTypingTarget(event.target)) {
        return;
      }
      if (!isRevealed && event.key === " ") {
        event.preventDefault();
        setIsRevealed(true);
        return;
      }
      const button = GRADE_BUTTONS.find((candidate) => candidate.shortcut === event.key);
      if (isRevealed && button) {
        event.preventDefault();
        grade(button.grade);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!current) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 560, mx: "auto", pt: 8, px: 2, alignItems: "flex-start" }}>
        {cards.length === 0 ? (
          <>
            <Typography variant="h5" component="h1">
              Nothing to review right now
            </Typography>
            <Typography color="text.secondary">Add more words, or come back when your next words are due.</Typography>
            <Button component={Link} href="/words" variant="contained">
              Add words
            </Button>
          </>
        ) : (
          <>
            <Typography variant="h5" component="h1">
              Session complete
            </Typography>
            <Typography color="text.secondary">
              You reviewed {reviewedCount} {reviewedCount === 1 ? "word" : "words"}.
            </Typography>
            <Stack direction="row" spacing={1}>
              <Button component={Link} href="/" variant="contained">
                Back to dashboard
              </Button>
              <Button onClick={onCheckForMore} disabled={isCheckingForMore}>
                {isCheckingForMore ? "Checking…" : "Check for more"}
              </Button>
            </Stack>
          </>
        )}
      </Stack>
    );
  }

  const { card } = current;

  return (
    <Stack spacing={3} sx={{ maxWidth: 560, mx: "auto", py: 4, px: 2 }}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <Typography variant="h5" component="h1">
          Review
        </Typography>
        <Typography color="text.secondary">{queue.length} left</Typography>
      </Stack>

      <MuiCard variant="outlined" component="section" aria-label="Current card">
        <CardContent>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Typography variant="h4" component="h2">
              {card.word.term}
            </Typography>
            {card.word.audioUrl && <AudioButton url={card.word.audioUrl} term={card.word.term} />}
          </Stack>

          {isRevealed && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>
                {card.word.partOfSpeech}
              </Typography>
              <Typography sx={{ mt: 1 }}>{card.word.definition}</Typography>
              {card.word.example && (
                <Typography color="text.secondary" sx={{ mt: 1, fontStyle: "italic" }}>
                  “{card.word.example}”
                </Typography>
              )}
              {card.note && (
                <Typography variant="body2" sx={{ mt: 2, whiteSpace: "pre-wrap" }}>
                  <Box component="span" sx={{ fontWeight: 600 }}>
                    Note:
                  </Box>{" "}
                  {card.note}
                </Typography>
              )}
            </Box>
          )}
        </CardContent>
      </MuiCard>

      {submitReview.isError && <Alert severity="error">{getErrorMessage(submitReview.error)}</Alert>}

      {isRevealed ? (
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }} role="group" aria-label="How well did you remember it?">
          {GRADE_BUTTONS.map((button) => (
            <Button
              key={button.grade}
              variant="contained"
              color={button.color}
              onClick={() => grade(button.grade)}
              disabled={submitReview.isPending}
              aria-keyshortcuts={button.shortcut}
              sx={{ flex: 1, minWidth: 96 }}
            >
              {button.label}
              <Box component="span" aria-hidden sx={{ ml: 1, opacity: 0.7, fontSize: "0.75em" }}>
                {button.shortcut}
              </Box>
            </Button>
          ))}
        </Stack>
      ) : (
        <Button variant="contained" size="large" onClick={() => setIsRevealed(true)} aria-keyshortcuts="Space">
          Show answer
        </Button>
      )}

      <Typography variant="caption" color="text.secondary">
        Keyboard: Space shows the answer, 1–4 grade it.
      </Typography>
    </Stack>
  );
}

function AudioButton({ url, term }: { url: string; term: string }) {
  function play() {
    new Audio(url).play().catch((error: unknown) => {
      console.warn(`Could not play the pronunciation of "${term}"`, error);
    });
  }

  return (
    <IconButton aria-label={`Play pronunciation of ${term}`} onClick={play}>
      <SvgIcon>
        <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
      </SvgIcon>
    </IconButton>
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export default ReviewPage;
