import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SelectedPartPicture } from "./SelectedPartPicture";
import type { IsolatedObject } from "../../types";
import { createPromptedProductIsolation } from "../../lib/promptableSegmentation";

vi.mock("../../lib/promptableSegmentation", () => ({ createPromptedProductIsolation: vi.fn() }));
const source = "data:image/jpeg;base64,test";
const mask = "data:image/png;base64,mask";
const belt: IsolatedObject = { name: "Belt", category: "engine", primary: false, focusMode: "crop",
  focusBox: { x: 0.25, y: 0.5, width: 0.2, height: 0.3, confidence: 0 }, isolatedImageBase64: "" };
const pulley: IsolatedObject = { ...belt, name: "Pulley", focusBox: { ...belt.focusBox, x: 0.5 } };
const segmented = { focusBox: belt.focusBox, frame: { capturedAt: "", imageBase64: mask }, isolatedImageBase64: mask };

describe("SelectedPartPicture", () => {
  beforeEach(() => {
    vi.mocked(createPromptedProductIsolation).mockReset();
    vi.stubGlobal("Image", class {
      naturalWidth = 800;
      naturalHeight = 400;
      onload: (() => void) | null = null;
      set src(_: string) { queueMicrotask(() => this.onload?.()); }
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  it("renders the actual selected pixels in their original aspect ratio, including after a mask decode failure", async () => {
    render(<SelectedPartPicture source={source} object={{ ...belt, focusMode: "mask", isolatedImageBase64: mask }} />);
    fireEvent.error(screen.getByRole("img", { name: "Item view for Belt" }));
    const crop = await screen.findByRole("img", { name: "Photo crop for Belt" });
    expect(crop).toHaveAttribute("viewBox", "200 200 160 120");
    expect(crop.querySelector("image")).toHaveAttribute("href", source);
    expect(crop.querySelector("rect")).toHaveAttribute("width", "160");
    expect(createPromptedProductIsolation).not.toHaveBeenCalled();
  });
  it("preserves a pending and completed isolation when the same area is rendered with a new object", async () => {
    let finish!: (v: typeof segmented) => void;
    vi.mocked(createPromptedProductIsolation).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const view = render(<SelectedPartPicture source={source} object={belt} />);
    await userEvent.click(screen.getByRole("button", { name: "Isolate selected part" }));
    view.rerender(<SelectedPartPicture source={source} object={{ ...belt, focusBox: { ...belt.focusBox } }} />);
    expect(screen.getByRole("button", { name: "Isolating part…" })).toBeDisabled();
    await act(async () => finish(segmented));
    view.rerender(<SelectedPartPicture source={source} object={{ ...belt, focusBox: { ...belt.focusBox } }} />);
    expect(screen.getByRole("img", { name: "Item view for Belt" })).toHaveAttribute("src", mask);
    expect(createPromptedProductIsolation).toHaveBeenCalledTimes(1);
  });
  it("discards a late local cutout after switching parts and keeps the selected crop if inference is unavailable", async () => {
    let finish!: (v: typeof segmented) => void;
    vi.mocked(createPromptedProductIsolation).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(null).mockResolvedValueOnce(segmented);
    const view = render(<SelectedPartPicture source={source} object={belt} />);
    await userEvent.click(screen.getByRole("button", { name: "Isolate selected part" }));
    view.rerender(<SelectedPartPicture source={source} object={pulley} />);
    await act(async () => finish(segmented));
    expect(await screen.findByRole("img", { name: "Photo crop for Pulley" })).toHaveAttribute("viewBox", "400 200 160 120");
    await userEvent.click(screen.getByRole("button", { name: "Isolate selected part" }));
    expect(await screen.findByRole("status")).toHaveTextContent("photo crop is still available");
    await userEvent.click(screen.getByRole("button", { name: "Isolate selected part" }));
    expect(await screen.findByRole("img", { name: "Item view for Pulley" })).toHaveAttribute("src", mask);
  });
});
