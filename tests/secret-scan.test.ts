import { afterEach, expect, it, vi } from "vitest";

const git = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ execFileSync: git }));
vi.mock("node:fs", () => ({
  existsSync: () => true,
  readFileSync: () => `sk-${"x".repeat(24)}`,
}));

afterEach(() => {
  vi.resetModules();
});
it("reports the tracked path without printing the matching secret or local environment file", async () => {
  git.mockReturnValue("src/example.ts\n.dev.vars\n");
  // @ts-expect-error JavaScript CLI entry point
  await expect(import("../scripts/check-secrets.mjs")).rejects.toThrow(/^secret-like values found: src\/example\.ts$/u);
});
