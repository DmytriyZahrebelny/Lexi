"use client";

import { Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import Link from "next/link";

import { useMe } from "../../lib/query/auth";

export default function DashboardPage() {
  const me = useMe();

  if (me.isPending) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", pt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (me.isError) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", pt: 8 }}>
        <Typography>Please log in to continue.</Typography>
      </Box>
    );
  }

  return (
    <Stack spacing={2} sx={{ maxWidth: 480, mx: "auto", pt: 8, px: 2 }}>
      <Typography variant="h5" component="h1">
        Welcome back, {me.data.email}
      </Typography>
      <Button component={Link} href="/words" variant="contained" sx={{ alignSelf: "flex-start" }}>
        Manage your words
      </Button>
    </Stack>
  );
}
