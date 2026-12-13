import { execFileSync } from "node:child_process";
import { isAbsolute } from "node:path";
import { expect, it } from "vitest";
// @ts-expect-error JavaScript helper used by the repository scripts
import { gitPath } from "../scripts/lib/git.mjs";

it("uses system Git without resolving project-local binaries on PATH", () => {
  expect(isAbsolute(gitPath)).toBe(true);
  expect(
    execFileSync(gitPath, ["rev-parse", "--is-inside-work-tree"], {
      encoding: "utf8",
      env: { ...process.env, PATH: "" },
    }).trim(),
  ).toBe("true");
});
