import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { accountApi } from "../src/features/account/api";

const user = vi.hoisted(() => ({ id: crypto.randomUUID(), username: "sample", membershipTier: "basic" as const }));
vi.mock("../src/pages/Landing", () => ({
  Landing: ({ onLogin }: { onLogin: (value: typeof user) => void }) => (
    <button type="button" onClick={() => onLogin(user)}>
      Login
    </button>
  ),
}));
vi.mock("../src/pages/ProfilePage", () => ({ ProfilePage: () => <p>Profile</p> }));
vi.mock("../src/features/account/api", () => ({ accountApi: { me: vi.fn(), logout: async () => undefined } }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it.each(["/", "/dark-lab"])("refreshes the session after login and clears it on logout at %s", async (path) => {
  const client = new QueryClient();
  client.setQueryData(["me"], null);
  vi.mocked(accountApi.me).mockResolvedValue({ user, csrfToken: "session", expiresAt: "" });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Login"));
  expect(await screen.findByText("Profile")).toBeVisible();
  expect(accountApi.me).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "ログアウトしてトップページに戻る" }));
  expect(await screen.findByText("Login")).toBeVisible();
  expect(client.getQueryData(["me"])).toBeNull();
});
