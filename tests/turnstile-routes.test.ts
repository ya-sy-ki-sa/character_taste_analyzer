import { HTTPException } from "hono/http-exception";
import { beforeEach, expect, it, vi } from "vitest";
import { createAuthRoutes } from "../worker/routes/auth";
import type { Env } from "../worker/types";

const verifyTurnstile = vi.hoisted(() => vi.fn());
vi.mock("../worker/auth", () => ({ verifyTurnstile, requireSession: vi.fn() }));

const env = { ENVIRONMENT: "local" } as Env;

beforeEach(() => {
  verifyTurnstile.mockReset();
  verifyTurnstile.mockRejectedValue(new HTTPException(403, { message: "verification stopped" }));
});

it.each([
  ["/users", { username: "観測者", turnstileToken: "signup-token" }, "signup"],
  [
    "/sessions",
    { username: "観測者", accessKey: "00000000-0000-4000-8000-000000000001", turnstileToken: "login-token" },
    "login",
  ],
] as const)("passes the %s action to Turnstile before account processing", async (path, body, action) => {
  const response = await createAuthRoutes().request(
    `https://lab.example${path}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" },
      body: JSON.stringify(body),
    },
    env,
  );
  expect(response.status).toBe(403);
  expect(verifyTurnstile).toHaveBeenCalledExactlyOnceWith(env, body.turnstileToken, action, "192.0.2.1");
});
