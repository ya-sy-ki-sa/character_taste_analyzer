import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { accountApi } from "../src/features/account/api";

vi.mock("../src/features/account/api", () => ({
  accountApi: { login: vi.fn(), register: vi.fn() },
}));

let Turnstile: typeof import("../src/components/Turnstile").Turnstile;
let Landing: typeof import("../src/pages/Landing").Landing;

beforeAll(async () => {
  vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "test-sitekey");
  ({ Turnstile } = await import("../src/components/Turnstile"));
  ({ Landing } = await import("../src/pages/Landing"));
});

afterEach(() => {
  cleanup();
  delete window.turnstile;
  document.querySelector('script[data-turnstile="true"]')?.remove();
  vi.clearAllMocks();
});

afterAll(() => vi.unstubAllEnvs());

function readyWidget() {
  const renderWidget = vi.fn().mockReturnValue("widget-1");
  const reset = vi.fn();
  const remove = vi.fn();
  window.turnstile = { render: renderWidget, reset, remove };
  return { renderWidget, reset, remove };
}

describe("Turnstile widget", () => {
  it("uses the surface action and refreshes a consumed or expired token", async () => {
    const widget = readyWidget();
    const onToken = vi.fn();
    const view = render(<Turnstile action="signup" onToken={onToken} resetKey={0} />);
    await waitFor(() => expect(widget.renderWidget).toHaveBeenCalledOnce());
    const options = widget.renderWidget.mock.calls[0][1] as Parameters<NonNullable<Window["turnstile"]>["render"]>[1];
    expect(options.action).toBe("signup");
    act(() => options.callback("fresh-token"));
    expect(onToken).toHaveBeenLastCalledWith("fresh-token");

    view.rerender(<Turnstile action="signup" onToken={onToken} resetKey={1} />);
    expect(widget.reset).toHaveBeenCalledWith("widget-1");
    expect(onToken).toHaveBeenLastCalledWith(undefined);

    act(() => options["expired-callback"]());
    expect(widget.reset).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert")).toHaveTextContent("期限が切れました");
    fireEvent.click(screen.getByRole("button", { name: "ボット確認を再試行" }));
    expect(widget.reset).toHaveBeenCalledTimes(3);
  });

  it("offers a retry when the script cannot load", async () => {
    render(<Turnstile action="login" onToken={vi.fn()} resetKey={0} />);
    const script = document.querySelector<HTMLScriptElement>('script[data-turnstile="true"]');
    expect(script).not.toBeNull();
    act(() => script?.dispatchEvent(new Event("error")));
    const retry = await screen.findByRole("button", { name: "ボット確認を再試行" });
    expect(screen.getByRole("alert")).toHaveTextContent("読み込めませんでした");
    fireEvent.click(retry);
    await waitFor(() => expect(document.querySelector('script[data-turnstile="true"]')).not.toBe(script));
  });
});

describe("landing authentication", () => {
  it("resets the login widget after a failed submission", async () => {
    const widget = readyWidget();
    vi.mocked(accountApi.login).mockRejectedValue(new Error("ログインキーが違います"));
    render(
      <MemoryRouter>
        <Landing domain="dark" onLogin={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    const dialog = screen.getByRole("dialog", { name: "観測記録を開く" });
    await waitFor(() => expect(widget.renderWidget).toHaveBeenCalledOnce());
    const options = widget.renderWidget.mock.calls[0][1] as Parameters<NonNullable<Window["turnstile"]>["render"]>[1];
    expect(options.action).toBe("login");
    fireEvent.change(screen.getByLabelText("ユーザー名"), { target: { value: "観測者" } });
    fireEvent.change(screen.getByLabelText("ログインキー"), {
      target: { value: "00000000-0000-4000-8000-000000000001" },
    });
    act(() => options.callback("login-token"));
    fireEvent.click(dialog.querySelector('button[type="submit"]') as HTMLButtonElement);
    await waitFor(() => expect(widget.reset).toHaveBeenCalledWith("widget-1"));
    expect(accountApi.login).toHaveBeenCalledWith(expect.objectContaining({ turnstileToken: "login-token" }));
    expect(screen.getByText("ログインキーが違います")).toBeInTheDocument();
  });

  it("resets the signup widget after a failed submission", async () => {
    const widget = readyWidget();
    vi.mocked(accountApi.register).mockRejectedValue(new Error("そのユーザー名は既に使用されています"));
    render(
      <MemoryRouter>
        <Landing domain="standard" onLogin={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "新規ユーザ作成" }));
    const dialog = screen.getByRole("dialog", { name: "観測者を登録する" });
    await waitFor(() => expect(widget.renderWidget).toHaveBeenCalledOnce());
    const options = widget.renderWidget.mock.calls[0][1] as Parameters<NonNullable<Window["turnstile"]>["render"]>[1];
    expect(options.action).toBe("signup");
    fireEvent.change(within(dialog).getByPlaceholderText("表示する名前"), { target: { value: "観測者" } });
    fireEvent.click(within(dialog).getByLabelText("利用上の注意を確認し、同意します"));
    act(() => options.callback("signup-token"));
    fireEvent.click(screen.getByRole("button", { name: "アクセスキーを発行" }));
    await waitFor(() => expect(widget.reset).toHaveBeenCalledWith("widget-1"));
    expect(accountApi.register).toHaveBeenCalledWith(
      expect.objectContaining({ turnstileToken: "signup-token" }),
      expect.any(String),
    );
  });
});
