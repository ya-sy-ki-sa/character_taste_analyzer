import { afterEach, expect, it, vi } from "vitest";

const compose = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ execFileSync: compose }));
vi.mock("node:fs", () => ({
  mkdirSync: vi.fn(),
  existsSync: () => true,
  readFileSync: () => JSON.stringify({ admin: "test", db: "test" }),
  writeFileSync: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.resetAllMocks();
});

async function runSonar(...args: string[]) {
  vi.stubGlobal("process", { ...process, argv: ["node", "sonar.mjs", ...args] });
  vi.stubEnv("GITHUB_ACTIONS", "false");
  // @ts-expect-error JavaScript CLI entry point
  await import("../scripts/sonar.mjs");
}

it.each(["success", "failure"])(
  "revokes the temporary token and stops both services after scanner %s",
  async (outcome) => {
    const calls: string[] = [];
    const responses: Record<string, unknown> = {
      "system/status": { status: "UP" },
      "authentication/validate": { valid: true },
      "projects/search": { components: [{}] },
      "user_tokens/generate": { token: "temporary" },
      "user_tokens/revoke": {},
    };
    vi.stubGlobal("fetch", async (url: string) => {
      const action = new URL(url).pathname.slice(5);
      calls.push(action);
      return Response.json(responses[action]);
    });
    compose.mockImplementation((_docker, args, options) => {
      calls.push(args.slice(3).join(" "));
      if (args.includes("scanner")) {
        expect(options.env.SONAR_TOKEN).toBe("temporary");
        if (outcome === "failure") throw new Error("scanner failed");
      }
    });
    if (outcome === "failure") await expect(runSonar()).rejects.toThrow("scanner failed");
    else await runSonar();
    expect(calls.slice(-3)).toEqual(["run --rm --no-deps scanner", "user_tokens/revoke", "stop sonar db"]);
  },
);

it("initializes a fresh server for dashboard use without starting a scan", async () => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const action = new URL(url).pathname.slice(5);
    calls.push(action);
    if (action === "system/status") return Response.json({ status: "UP" });
    if (action === "authentication/validate") return Response.json({ valid: false });
    if (action === "projects/search") return Response.json({ components: [] });
    return new Response(null, { status: 204 });
  });
  await runSonar("--start");
  expect(calls).toEqual([
    "system/status",
    "authentication/validate",
    "users/change_password",
    "projects/search",
    "projects/create",
  ]);
  expect(compose).toHaveBeenCalledTimes(1);
  expect(compose.mock.calls[0][1].slice(3)).toEqual(["up", "-d", "sonar"]);
});
