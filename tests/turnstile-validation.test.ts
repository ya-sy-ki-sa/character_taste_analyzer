import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "../worker/auth";
import type { Env } from "../worker/types";

const env = {
  ENVIRONMENT: "production",
  APP_ORIGIN: "https://lab.example:8443",
  TURNSTILE_SECRET: "test-secret",
  LLM_PROVIDER: "openai",
} as Env;

function siteverifyResponse(result: unknown, status = 200) {
  return new Response(JSON.stringify(result), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => vi.unstubAllGlobals());

describe("Turnstile Siteverify", () => {
  it.each(["signup", "login"] as const)(
    "accepts only the matching %s action and APP_ORIGIN hostname",
    async (action) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(siteverifyResponse({ success: true, action, hostname: "lab.example" }));
      vi.stubGlobal("fetch", fetchMock);

      await verifyTurnstile(env, "fresh-token", action, "192.0.2.1");

      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
      expect(request.method).toBe("POST");
      expect(request.headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded" });
      expect(request.signal).toBeInstanceOf(AbortSignal);
      expect(new URLSearchParams(request.body as URLSearchParams).get("response")).toBe("fresh-token");
      expect(new URLSearchParams(request.body as URLSearchParams).get("remoteip")).toBe("192.0.2.1");
    },
  );

  it.each([
    { success: false, action: "signup", hostname: "lab.example" },
    { success: true, action: "login", hostname: "lab.example" },
    { success: true, action: "signup", hostname: "other.example" },
    { success: true, action: "signup" },
    null,
  ])("rejects unsuccessful or mismatched verification: %j", async (result) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(siteverifyResponse(result)));
    await expect(verifyTurnstile(env, "fresh-token", "signup")).rejects.toMatchObject({ status: 400 });
  });

  it.each(["network", "http", "json"] as const)("fails closed on %s errors", async (failure) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => {
        if (failure === "network") return Promise.reject(new Error("network down"));
        if (failure === "http") return Promise.resolve(siteverifyResponse({}, 502));
        return Promise.resolve(new Response("not json"));
      }),
    );
    await expect(verifyTurnstile(env, "fresh-token", "signup")).rejects.toMatchObject({ status: 503 });
  });

  it("rejects missing, oversized and misconfigured submissions before fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(verifyTurnstile(env, undefined, "signup")).rejects.toMatchObject({ status: 400 });
    await expect(verifyTurnstile(env, "x".repeat(2049), "signup")).rejects.toMatchObject({ status: 400 });
    await expect(verifyTurnstile({ ...env, APP_ORIGIN: "invalid" }, "token", "signup")).rejects.toMatchObject({
      status: 503,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["fake", "replay"] as const)("keeps local %s flows offline even with a secret", async (provider) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await verifyTurnstile({ ...env, ENVIRONMENT: "local", LLM_PROVIDER: provider }, undefined, "signup");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
