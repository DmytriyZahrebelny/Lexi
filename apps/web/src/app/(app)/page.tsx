"use client";

import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from "@mui/material";
import Link from "next/link";

import { getErrorMessage } from "../../lib/errors";
import { useStats } from "../../lib/query/stats";

export function DashboardPage() {
  const stats = useStats();

  if (stats.isPending) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", pt: 8 }}>
        <CircularProgress aria-label="Loading your progress" />
      </Box>
    );
  }

  if (stats.isError) {
    return (
      <Box sx={{ maxWidth: 720, mx: "auto", pt: 4, px: 2 }}>
        <Alert severity="error">{getErrorMessage(stats.error)}</Alert>
      </Box>
    );
  }

  const { dueToday, learned, total, streak } = stats.data;

  if (total === 0) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 720, mx: "auto", pt: 8, px: 2, alignItems: "flex-start" }}>
        <Typography variant="h4" component="h1">
          Welcome to Lexi
        </Typography>
        <Typography color="text.secondary">
          Add the English words you want to learn, and Lexi will schedule reviews so they stick.
        </Typography>
        <Button component={Link} href="/words" variant="contained">
          Add your first word
        </Button>
      </Stack>
    );
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 720, mx: "auto", py: 4, px: 2 }}>
      <Typography variant="h4" component="h1">
        Today
      </Typography>

      <Box
        component="dl"
        sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 2, m: 0 }}
      >
        <StatTile label="Due today" value={dueToday} />
        <StatTile label="Learned" value={learned} detail={`of ${total} ${total === 1 ? "word" : "words"}`} />
        <StatTile label="Day streak" value={streak} />
      </Box>

      {dueToday > 0 ? (
        <Button component={Link} href="/review" variant="contained" size="large" sx={{ alignSelf: "flex-start" }}>
          Start review
        </Button>
      ) : (
        <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
          <Button variant="contained" size="large" disabled>
            Start review
          </Button>
          <Typography color="text.secondary">You're all caught up for today.</Typography>
        </Stack>
      )}
    </Stack>
  );
}

function StatTile({ label, value, detail }: { label: string; value: number; detail?: string }) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography component="dt" variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography component="dd" variant="h3" sx={{ m: 0 }}>
        {value}
        {detail && (
          <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1 }}>
            {detail}
          </Typography>
        )}
      </Typography>
    </Paper>
  );
}

export default DashboardPage;
