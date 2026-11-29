import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { logoutUser } from "../../../lib/api/auth";
import { cardsQueryKey } from "../../../lib/query/cards";
import { AppHeader } from "../app-header";

const push = vi.fn();
let pathname = "/";

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push }),
}));

vi.mock("../../../lib/api/auth", () => ({
  logoutUser: vi.fn(),
}));

function renderHeader(queryClient = new QueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return render(<AppHeader />, { wrapper });
}

beforeEach(() => {
  push.mockReset();
  vi.mocked(logoutUser).mockReset();
  pathname = "/";
});

describe("AppHeader", () => {
  it("links to the dashboard, words and review pages, marking the current one", () => {
    pathname = "/words";
    renderHeader();

    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute("href", "/review");
    expect(screen.getByRole("link", { name: "Words" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  it("logs out, drops the previous user's cached data and goes to the login page", async () => {
    vi.mocked(logoutUser).mockResolvedValue();
    const queryClient = new QueryClient();
    queryClient.setQueryData(cardsQueryKey, []);
    const user = userEvent.setup();
    renderHeader(queryClient);

    await user.click(screen.getByRole("button", { name: "Log out" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/login"));
    expect(logoutUser).toHaveBeenCalled();
    expect(queryClient.getQueryData(cardsQueryKey)).toBeUndefined();
  });
});
