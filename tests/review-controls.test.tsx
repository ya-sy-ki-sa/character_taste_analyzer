import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { darkResponseChannelCatalog } from "../shared/dark-response-channels";
import { AddDeltaControl, CustomizationDeltaCard } from "../src/features/entries/CustomizationDeltaControls";
import {
  AddPreferenceAssertionControl,
  PreferenceAssertionEditControl,
} from "../src/features/entries/PreferenceAssertionControls";
import { reviewSummaryValue, understandingSummaryLabel } from "../src/features/entries/presentation";
import { AddValueStanceControl, ValueStanceEditControl } from "../src/features/entries/ValueStanceControls";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}
function change(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

it("clears the original value when changing a proposed modification to an addition", async () => {
  const save = vi.fn().mockResolvedValue(true);
  render(<AddDeltaControl disabled={false} onMutate={save} />);
  click("＋ 差分を手動追加");
  expect(screen.queryByRole("option", { name: "原典の設定を適用しない" })).toBeNull();
  change("変更の種類", "modify");
  change("原典の設定", "旧設定");
  change("変更後の設定", " 新設定 ");
  change("変更の種類", "add");
  change("補足・判定理由（任意）", " 理由 ");
  click("追加する");
  expect(await screen.findByRole("button", { name: "＋ 差分を手動追加" })).toBeEnabled();
  expect(save).toHaveBeenCalledWith({
    action: "add_delta",
    operation: "add",
    beforeValue: null,
    afterValue: "新設定",
    reasonText: "理由",
  });
});

it("drops the replacement when removing a setting and asks before deleting a delta", async () => {
  const save = vi.fn().mockResolvedValue(true);
  const item = {
    id: "delta",
    operation: "modify",
    before_value: "旧設定",
    after_value: "新設定",
    reason_text: null,
    confidence: 0.8,
    status: "corrected",
  };
  render(<CustomizationDeltaCard item={item} targetName="人物" editable onMutate={save} />);
  click("修正");
  change("変更の種類", "remove");
  expect(screen.queryByLabelText("変更後の設定")).toBeNull();
  click("修正を保存");
  expect(await screen.findByText("ユーザー修正")).toBeVisible();
  expect(save).toHaveBeenCalledWith({
    action: "update_delta",
    targetId: item.id,
    operation: "remove",
    beforeValue: "旧設定",
    afterValue: null,
    reasonText: null,
  });
  vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  click("削除");
  expect(save).toHaveBeenCalledTimes(1);
  click("削除");
  expect(save).toHaveBeenLastCalledWith({ action: "delete_delta", targetId: item.id });
});

it("saves the chosen stance and orientation for a new target", async () => {
  const save = vi.fn().mockResolvedValue(true);
  render(<AddValueStanceControl disabled={false} onMutate={save} />);
  click("＋ 価値スタンスを手動追加");
  change("対象の価値・行為・結末", "選択");
  change("価値傾向", "self_defined");
  change("あなたの捉え方", "ambivalent");
  click("保存");
  expect(await screen.findByText("＋ 価値スタンスを手動追加")).toBeVisible();
  expect(save).toHaveBeenCalledWith({
    action: "add_value_stance",
    targetRef: "選択",
    orientation: "self_defined",
    stance: "ambivalent",
  });
});

it("keeps an existing stance open for retry if the update fails", async () => {
  const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const item = { id: "stance", target_ref: "選択", orientation: "good", stance: "affirm" };
  render(<ValueStanceEditControl item={item} disabled={false} onMutate={save} />);
  click("編集");
  change("あなたの捉え方", "accept");
  click("保存");
  await save.mock.results[0].value;
  expect(screen.getByLabelText("あなたの捉え方")).toHaveValue("accept");
  click("保存");
  expect(await screen.findByText("編集")).toBeVisible();
  expect(save).toHaveBeenLastCalledWith({
    action: "update_value_stance",
    targetId: item.id,
    targetRef: "選択",
    orientation: "good",
    stance: "accept",
  });
});

it("adds a dark preference with the selected attribute, response channel and strength", async () => {
  const save = vi.fn().mockResolvedValue(true);
  const channel = darkResponseChannelCatalog[0].value;
  render(
    <AddPreferenceAssertionControl
      disabled={false}
      onMutate={save}
      domain="dark"
      ontologyAttributes={[{ stableKey: "dark.harm.cruelty", label: "残酷さ" }]}
    />,
  );
  click("＋ 好みの候補を手動追加");
  change("好みの属性名", "冷酷さ");
  change("Ontology属性", "dark.harm.cruelty");
  change("反応経路", channel);
  change("支持", "mixed");
  change(/^強さ/u, "0.5");
  click("好みの候補を追加");
  expect(await screen.findByText("＋ 好みの候補を手動追加")).toBeVisible();
  expect(save).toHaveBeenCalledWith({
    action: "add_preference",
    rawLabel: "冷酷さ",
    polarity: "mixed",
    responseChannel: channel,
    attributeStableKey: "dark.harm.cruelty",
    strength: 0.5,
  });
});

it("distinguishes a channel-only change from a preference edit", async () => {
  const save = vi.fn().mockResolvedValue(true);
  const item = {
    id: "pref",
    raw_label: "勇気",
    stable_key: null,
    polarity: "negative",
    strength: 0.6,
    response_channel: "person_liking",
  };
  render(
    <PreferenceAssertionEditControl
      disabled={false}
      onMutate={save}
      domain="standard"
      item={item}
      ontologyAttributes={[]}
    />,
  );
  click("編集");
  change("反応経路", "");
  click("修正を保存");
  expect(await screen.findByText("編集")).toBeVisible();
  expect(save).toHaveBeenCalledWith({ action: "set_response_channel", targetId: item.id, responseChannel: null });
  click("編集");
  change("好みの属性名", "大胆さ");
  click("修正を保存");
  expect(await screen.findByText("編集")).toBeVisible();
  expect(save).toHaveBeenLastCalledWith(
    expect.objectContaining({ action: "update_preference", targetId: item.id, rawLabel: "大胆さ" }),
  );
});

it("labels dark summaries and hides empty values while retaining unknown fields", () => {
  expect(understandingSummaryLabel("darkState")).toBe("主体性・支配構造");
  expect(understandingSummaryLabel("unknown")).toBe("その他の特徴");
  expect(reviewSummaryValue({ before: "旅人", onset: null, activeState: "", other: "王" })).toBe(
    "変化前: 旅人 ／ other: 王",
  );
  expect(reviewSummaryValue(["旅人", "王"])).toBe("旅人、王");
  for (const value of [[], {}, null]) expect(reviewSummaryValue(value)).toBe("—");
});
