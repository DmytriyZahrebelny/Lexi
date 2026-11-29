"use client";

import { AppBar, Box, Button, Toolbar, Typography } from "@mui/material";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { useLogout } from "../../lib/query/auth";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard" },
  { href: "/words", label: "Words" },
  { href: "/review", label: "Review" },
];

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const logout = useLogout();

  return (
    <AppBar position="static" color="default" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
      <Toolbar component="nav" aria-label="Main" sx={{ gap: 1 }}>
        <Typography variant="h6" component="span" sx={{ mr: 2 }}>
          Lexi
        </Typography>
        {NAV_ITEMS.map((item) => {
          const isCurrent = pathname === item.href;
          return (
            <Button
              key={item.href}
              component={Link}
              href={item.href}
              color={isCurrent ? "primary" : "inherit"}
              aria-current={isCurrent ? "page" : undefined}
            >
              {item.label}
            </Button>
          );
        })}
        <Box sx={{ flexGrow: 1 }} />
        <Button
          color="inherit"
          disabled={logout.isPending}
          onClick={() => logout.mutate(undefined, { onSuccess: () => router.push("/login") })}
        >
          Log out
        </Button>
      </Toolbar>
    </AppBar>
  );
}
