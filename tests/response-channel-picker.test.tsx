import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { darkResponseChannelCatalog } from "../shared/dark-response-channels";
import { popularChannelOptions, ResponseChannelPicker } from "../src/features/entries/ResponseChannelPicker";

afterEach(cleanup);
it.each(["standard", "dark"] as const)("associates each %s channel with its label and description", (domain) => {
  const option = domain === "dark" ? darkResponseChannelCatalog[0] : popularChannelOptions[0];
  const onChange = vi.fn();
  render(<ResponseChannelPicker domain={domain} selected={[]} onChange={onChange} />);
  const input = screen.getByRole("checkbox", { name: option.label });
  expect(input).toHaveAccessibleDescription(option.description);
  fireEvent.click(screen.getByText(option.label));
  expect(onChange).toHaveBeenCalledWith(option.value, true);
});
