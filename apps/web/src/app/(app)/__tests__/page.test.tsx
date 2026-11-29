import type { Stats } from "@lexi/shared";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError } from "../../../lib/api/http";
import { fetchStats } from "../../../lib/api/stats";
import { DashboardPage } from "../page";

vi.mock("../../../lib/api/stats", () => ({
  fetchStats: vi.fn(),
}));

function renderDashboard(stats: Stats) {
  vi.mocked(fetchStats).mockResolvedValue(stats);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return render(<DashboardPage />, { wrapper });
}

// Each tile is a <dt> label followed by its <dd> value.
function statValue(label: string) {
  return screen.getByText(label, { selector: "dt" }).nextElementSibling;
}

beforeEach(() => {
  vi.mocked(fetchStats).mockReset();
});

describe("DashboardPage", () => {
  it("shows words due today, words learned out of the total, and the streak", async () => {
    renderDashboard({ dueToday: 5, learned: 3, total: 12, streak: 4 });

    await screen.findByRole("heading", { name: "Today" });
    expect(statValue("Due today")).toHaveTextContent("5");
    expect(statValue("Learned")).toHaveTextContent("3of 12 words");
    expect(statValue("Day streak")).toHaveTextContent("4");
  });

  it("links to the review session when words are due", async () => {
    renderDashboard({ dueToday: 5, learned: 3, total: 12, streak: 4 });

    expect(await screen.findByRole("link", { name: "Start review" })).toHaveAttribute("href", "/review");
  });

  it("disables Start review when nothing is due today", async () => {
    renderDashboard({ dueToday: 0, learned: 3, total: 12, streak: 4 });

    expect(await screen.findByRole("button", { name: "Start review" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: "Start review" })).not.toBeInTheDocument();
    expect(screen.getByText(/all caught up/i)).toBeInTheDocument();
  });

  it("points a new user to the words page", async () => {
    renderDashboard({ dueToday: 0, learned: 0, total: 0, streak: 0 });

    expect(await screen.findByRole("heading", { name: "Welcome to Lexi" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add your first word" })).toHaveAttribute("href", "/words");
    expect(screen.queryByText("Due today")).not.toBeInTheDocument();
  });

  it("shows an error when the stats can't be loaded", async () => {
    vi.mocked(fetchStats).mockRejectedValue(new HttpError(500, "Request failed with status 500."));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <DashboardPage />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Request failed with status 500.");
  });
});
