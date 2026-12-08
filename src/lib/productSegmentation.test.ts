import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSegmentedProductIsolation, getProductSegmentationModel, isProductSegmentationEnabled, resetProductSegmentationForTests, warmProductSegmentation } from "./productSegmentation";

const { pipeline, supportsWebGpu, rawImageState } = vi.hoisted(() => ({
  pipeline: vi.fn(),
  supportsWebGpu: vi.fn(),
  rawImageState: { current: undefined as unknown },
}));
vi.mock("@huggingface/transformers", () => ({
  pipeline,
  get RawImage() {
    return rawImageState.current;
  },
}));
vi.mock("./webgpu", () => ({ supportsWebGpu }));

describe("productSegmentation", () => {
  beforeEach(() => {
    resetProductSegmentationForTests();
    rawImageState.current = undefined;
    pipeline.mockReset();
    supportsWebGpu.mockReset().mockResolvedValue(true);
  });

  afterEach(() => {
    rawImageState.current = undefined;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetProductSegmentationForTests();
  });

  it("falls back to WASM q8 when WebGPU is unavailable", async () => {
    supportsWebGpu.mockResolvedValue(false);
    const run = vi.fn().mockResolvedValue(null);
    pipeline.mockResolvedValue(run);

    warmProductSegmentation();
    expect(await createSegmentedProductIsolation({ imageBase64: "data:image/png;base64,test", capturedAt: "2026-09-27" })).toBeNull();
    expect(pipeline).toHaveBeenCalledTimes(1);
    expect(pipeline).toHaveBeenCalledWith("background-removal", "onnx-community/MVANet-ONNX", { dtype: "q8", device: "wasm" });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("uses WebGPU when available and caches the pipeline per model:device", async () => {
    const run = vi.fn().mockResolvedValue(null);
    pipeline.mockResolvedValue(run);

    expect(await createSegmentedProductIsolation({ imageBase64: "data:image/png;base64,test", capturedAt: "2026-09-27" })).toBeNull();
    expect(await createSegmentedProductIsolation({ imageBase64: "data:image/png;base64,test", capturedAt: "2026-09-27" })).toBeNull();
    expect(pipeline).toHaveBeenCalledTimes(1);
    expect(pipeline).toHaveBeenCalledWith("background-removal", "onnx-community/MVANet-ONNX", expect.objectContaining({ device: "webgpu" }));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("falls back once to WASM q8 when WebGPU pipeline init fails and caches the WASM pipeline", async () => {
    vi.stubEnv("VITE_DEEPSPEC_SEGMENTATION_DTYPE", "fp16");
    const run = vi.fn().mockResolvedValue(null);
    pipeline
      .mockRejectedValueOnce(new Error("Unsupported GPU"))
      .mockResolvedValueOnce(run);

    expect(await createSegmentedProductIsolation({ imageBase64: "data:image/png;base64,test", capturedAt: "2026-09-27" })).toBeNull();
    expect(pipeline).toHaveBeenCalledTimes(2);
    expect(pipeline).toHaveBeenNthCalledWith(1, "background-removal", "onnx-community/MVANet-ONNX", { dtype: "fp16", device: "webgpu" });
    expect(pipeline).toHaveBeenNthCalledWith(2, "background-removal", "onnx-community/MVANet-ONNX", { dtype: "q8", device: "wasm" });

    // Subsequent call reuses cached `${model}:wasm` pipeline without retrying failed WebGPU.
    expect(await createSegmentedProductIsolation({ imageBase64: "data:image/png;base64,test", capturedAt: "2026-09-27" })).toBeNull();
    expect(pipeline).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("decodes data-URL frames via canvas into RawImage before calling the pipeline", async () => {
    const canvasRawImage = { kind: "mvanet-canvas-raw-image" };
    const fromCanvas = vi.fn().mockReturnValue(canvasRawImage);
    const read = vi.fn();
    rawImageState.current = { fromCanvas, read };

    vi.stubGlobal("Image", class {
      width = 16;
      height = 16;
      naturalWidth = 16;
      naturalHeight = 16;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4) }),
    } as unknown as CanvasRenderingContext2D);

    const run = vi.fn().mockResolvedValue(null);
    pipeline.mockResolvedValue(run);

    await createSegmentedProductIsolation({ imageBase64: "data:image/png;base64,test", capturedAt: "2026-09-27" });

    expect(fromCanvas).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith(canvasRawImage);
  });

  it("skips model creation completely when VITE_DEEPSPEC_SEGMENTATION is off", async () => {
    vi.stubEnv("VITE_DEEPSPEC_SEGMENTATION", "off");
    warmProductSegmentation();
    expect(await createSegmentedProductIsolation({ imageBase64: "data:image/png;base64,test", capturedAt: "2026-09-27" })).toBeNull();
    expect(pipeline).not.toHaveBeenCalled();
  });

  it("keeps product isolation enabled by default", () => {
    expect(isProductSegmentationEnabled({})).toBe(true);
    expect(getProductSegmentationModel({})).toBe("onnx-community/MVANet-ONNX");
  });

  it.each(["off", "false", "0"])("lets preview builds disable product isolation with %s", (value) => {
    expect(isProductSegmentationEnabled({ VITE_DEEPSPEC_SEGMENTATION: value })).toBe(false);
  });

  it("uses the configured segmentation model when supplied", () => {
    expect(getProductSegmentationModel({
      VITE_DEEPSPEC_SEGMENTATION_MODEL: "custom/product-mask",
    })).toBe("custom/product-mask");
  });
});
