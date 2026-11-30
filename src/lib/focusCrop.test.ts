import { afterEach, expect, it, vi } from "vitest";
import { createFocusedScanCrop } from "./focusCrop";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("sends exactly the selected pixels at the edge of the original, including small components", async () => {
  vi.stubGlobal("Image", class {
    naturalWidth = 200;
    naturalHeight = 100;
    onload?: () => void;
    set src(_value: string) { this.onload?.(); }
  });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,YQ==");
  const target = { x: 0.89, y: 0.75, width: 0.2, height: 0.5 };
  expect(await createFocusedScanCrop("frame", target, "selection")).toBe("data:image/jpeg;base64,YQ==");
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 178, 75, 22, 25, 0, 0, 22, 25);
});
