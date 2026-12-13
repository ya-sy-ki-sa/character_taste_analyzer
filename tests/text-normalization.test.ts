import { expect, it } from "vitest";
import { darkKeywordAttributes } from "../worker/features/analysis/deterministic";
import { localizeUnderstandingSummary } from "../worker/features/profile/attribute-labels";
import { randomToken } from "../worker/lib/crypto";
import { parseJson } from "../worker/llm/response";
import { canonicalSourceUrl } from "../worker/platform/provenance/urls";

it("extracts fenced JSON arrays and falls back to an object for an unclosed fence", () => {
  expect(parseJson("結果\n```JSON\n  [1,2]\n```\n補足")).toEqual([1, 2]);
  expect(parseJson('結果\n```json\n{"ok":true}')).toEqual({ ok: true });
});

it("removes long trailing slash runs without changing internal separators or the root", () => {
  expect(canonicalSourceUrl(`https://example.org/a//b${"/".repeat(20000)}?utm_source=test&x=1`)).toBe(
    "https://example.org/a//b?x=1",
  );
  expect(canonicalSourceUrl("https://example.org////")).toBe("https://example.org/");
});

it("preserves prose and localizes keys separated by either comma", () => {
  const labels = new Map([
    ["a.x", "甲"],
    ["b.y", "乙"],
  ]);
  expect(localizeUnderstandingSummary({ values: ["a.x 、 b.y , a.x", "甲、乙"] }, labels)).toEqual({
    values: ["甲、乙、甲", "甲、乙"],
  });
});

it("matches repeated dark cues within the same line only", () => {
  const matches = (value: string) =>
    darkKeywordAttributes.some(([pattern, key]) => key === "dark.outcome.remains_dark" && pattern.test(value));
  expect(matches(`${"闇".repeat(20000)}を維持`)).toBe(true);
  expect(matches("闇\n維持")).toBe(false);
});

it("encodes tokens without padding for each base64 remainder", () => {
  for (const size of [1, 2, 3]) {
    const token = randomToken(size);
    expect(token).toMatch(/^[a-zA-Z0-9_-]+$/u);
    expect(token).toHaveLength(Math.ceil((size * 4) / 3));
  }
});
