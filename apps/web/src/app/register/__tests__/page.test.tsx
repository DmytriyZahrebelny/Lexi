import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { registerUser } from "../../../lib/api/auth";
import { RegisterPage } from "../page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("../../../lib/api/auth", () => ({
  registerUser: vi.fn(),
}));

function renderWithProviders(ui: ReactNode) {
  const queryClient = new QueryClient();
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("RegisterPage", () => {
  it("shows validation errors instead of submitting when fields are invalid", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RegisterPage />);

    await user.type(screen.getByLabelText(/email/i), "not-an-email");
    await user.type(screen.getByLabelText(/password/i), "short");
    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByText(/valid email/i)).toBeInTheDocument();
    expect(await screen.findByText(/at least 8 characters/i)).toBeInTheDocument();
  });

  it("sends the browser's timezone along with the credentials", async () => {
    vi.mocked(registerUser).mockResolvedValue({ id: "1", email: "user@example.com", createdAt: new Date().toISOString() });
    const user = userEvent.setup();
    renderWithProviders(<RegisterPage />);

    await user.type(screen.getByLabelText(/email/i), "user@example.com");
    await user.type(screen.getByLabelText(/password/i), "correct-horse");
    await user.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() =>
      expect(registerUser).toHaveBeenCalledWith({
        email: "user@example.com",
        password: "correct-horse",
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    );
  });
});
