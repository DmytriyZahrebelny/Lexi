"use client";

import { addCardSchema, type AddCardInput, type Card } from "@lexi/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  Card as MuiCard,
  CardActions,
  CardContent,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { getErrorMessage } from "../../../lib/errors";
import { useAddCard, useCards, useDeleteCard, useUpdateCardNote } from "../../../lib/query/cards";

const NOTE_MAX_LENGTH = 1000;

export function WordsPage() {
  const cards = useCards();

  return (
    <Stack spacing={3} sx={{ maxWidth: 720, mx: "auto", py: 4, px: 2 }}>
      <Typography variant="h4" component="h1">
        Your words
      </Typography>

      <AddWordForm />

      {cards.isPending && (
        <Box sx={{ display: "flex", justifyContent: "center", pt: 4 }}>
          <CircularProgress aria-label="Loading your words" />
        </Box>
      )}

      {cards.isError && <Alert severity="error">{getErrorMessage(cards.error)}</Alert>}

      {cards.isSuccess && cards.data.length === 0 && (
        <Typography color="text.secondary">No words yet. Add the first word you want to learn above.</Typography>
      )}

      {cards.isSuccess && cards.data.length > 0 && (
        <Stack component="ul" spacing={2} sx={{ listStyle: "none", p: 0, m: 0 }} aria-label="Your words">
          {cards.data.map((card) => (
            <Box component="li" key={card.id}>
              <WordCard card={card} />
            </Box>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function AddWordForm() {
  const addCard = useAddCard();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AddCardInput>({ resolver: zodResolver(addCardSchema) });

  const onSubmit = handleSubmit((values) => {
    addCard.mutate(values, { onSuccess: () => reset() });
  });

  // A server error (not found, duplicate, dictionary down) belongs to the field, like a validation error.
  const errorMessage = errors.term?.message ?? (addCard.isError ? getErrorMessage(addCard.error) : undefined);

  return (
    <Stack
      component="form"
      onSubmit={onSubmit}
      direction={{ xs: "column", sm: "row" }}
      spacing={1}
      sx={{ alignItems: { sm: "flex-start" } }}
      noValidate
    >
      <TextField
        label="Add a word"
        placeholder="e.g. serendipity"
        autoComplete="off"
        fullWidth
        error={!!errorMessage}
        helperText={errorMessage}
        {...register("term", { onChange: () => addCard.reset() })}
      />
      <Button type="submit" variant="contained" disabled={addCard.isPending} sx={{ height: 56, flexShrink: 0 }}>
        {addCard.isPending ? "Looking up…" : "Add"}
      </Button>
    </Stack>
  );
}

function WordCard({ card }: { card: Card }) {
  const updateNote = useUpdateCardNote();
  const deleteCard = useDeleteCard();
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const { word } = card;

  function startEditingNote() {
    setNoteDraft(card.note ?? "");
    updateNote.reset();
    setIsEditingNote(true);
  }

  function saveNote() {
    updateNote.mutate({ id: card.id, note: noteDraft }, { onSuccess: () => setIsEditingNote(false) });
  }

  return (
    <MuiCard variant="outlined" component="article" aria-labelledby={`word-${card.id}`}>
      <CardContent>
        <Stack direction="row" spacing={1} sx={{ alignItems: "baseline" }}>
          <Typography id={`word-${card.id}`} variant="h6" component="h2">
            {word.term}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>
            {word.partOfSpeech}
          </Typography>
        </Stack>
        <Typography sx={{ mt: 1 }}>{word.definition}</Typography>
        {word.example && (
          <Typography color="text.secondary" sx={{ mt: 1, fontStyle: "italic" }}>
            “{word.example}”
          </Typography>
        )}

        {isEditingNote ? (
          <Stack spacing={1} sx={{ mt: 2 }}>
            <TextField
              label="Note"
              multiline
              minRows={2}
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              error={updateNote.isError}
              helperText={updateNote.isError ? getErrorMessage(updateNote.error) : undefined}
              slotProps={{ htmlInput: { maxLength: NOTE_MAX_LENGTH } }}
              autoFocus
            />
            <Stack direction="row" spacing={1}>
              <Button variant="contained" size="small" onClick={saveNote} disabled={updateNote.isPending}>
                {updateNote.isPending ? "Saving…" : "Save note"}
              </Button>
              <Button size="small" onClick={() => setIsEditingNote(false)} disabled={updateNote.isPending}>
                Cancel
              </Button>
            </Stack>
          </Stack>
        ) : (
          card.note && (
            <Typography variant="body2" sx={{ mt: 2, whiteSpace: "pre-wrap" }}>
              <Box component="span" sx={{ fontWeight: 600 }}>
                Note:
              </Box>{" "}
              {card.note}
            </Typography>
          )
        )}
      </CardContent>

      {!isEditingNote && (
        <CardActions>
          <Button size="small" onClick={startEditingNote}>
            {card.note ? "Edit note" : "Add note"}
          </Button>
          <Button size="small" color="error" onClick={() => setIsConfirmingDelete(true)}>
            Remove
          </Button>
        </CardActions>
      )}

      <Dialog
        open={isConfirmingDelete}
        onClose={() => setIsConfirmingDelete(false)}
        aria-labelledby={`remove-${card.id}-title`}
      >
        <DialogTitle id={`remove-${card.id}-title`}>Remove “{word.term}”?</DialogTitle>
        <DialogContent>
          <DialogContentText>The word and its review progress will be removed from your list.</DialogContentText>
          {deleteCard.isError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {getErrorMessage(deleteCard.error)}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIsConfirmingDelete(false)} disabled={deleteCard.isPending}>
            Cancel
          </Button>
          <Button color="error" onClick={() => deleteCard.mutate(card.id)} disabled={deleteCard.isPending}>
            {deleteCard.isPending ? "Removing…" : "Remove"}
          </Button>
        </DialogActions>
      </Dialog>
    </MuiCard>
  );
}

export default WordsPage;
