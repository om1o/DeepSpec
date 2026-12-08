import { afterEach, describe, expect, it, vi } from "vitest";
import { canDecodeRawImageViaCanvas, configureSameOriginOnnxRuntime, createRawImageFromHtmlImage } from "./browserTransformers";

describe("configureSameOriginOnnxRuntime", () => {
  it("removes the remote ONNX runtime override before a browser pipeline starts", () => {
    const wasm = {
      wasmPaths: {
        mjs: "https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/runtime.mjs",
        wasm: "https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/runtime.wasm",
      },
    };

    configureSameOriginOnnxRuntime({ env: { backends: { onnx: { wasm } } } });

    expect(wasm.wasmPaths).toEqual({ wasm: expect.stringContaining("ort-wasm-simd-threaded.asyncify.wasm") });
    expect(wasm.wasmPaths.wasm).not.toContain("cdn.jsdelivr.net");
  });

  it("is a no-op for a mocked module without an ONNX environment", () => {
    expect(() => configureSameOriginOnnxRuntime({})).not.toThrow();
  });
});

describe("createRawImageFromHtmlImage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const makeImage = (width = 4, height = 3) => ({
    width,
    height,
    naturalWidth: width,
    naturalHeight: height,
  }) as unknown as HTMLImageElement;

  it("decodes via RawImage.fromCanvas without reading URLs", () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
      getImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    const sentinel = { kind: "from-canvas" };
    const fromCanvas = vi.fn().mockReturnValue(sentinel);
    const read = vi.fn();

    const result = createRawImageFromHtmlImage({ fromCanvas, read }, makeImage(16, 12));

    expect(result).toBe(sentinel);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 16, 12);
    expect(fromCanvas).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
  });

  it("constructs new RawImage(rgba, w, h, 4) when fromCanvas is absent or throws", () => {
    const pixels = new Uint8ClampedArray(4 * 3 * 4).fill(128);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => ({ data: pixels }),
    } as unknown as CanvasRenderingContext2D);

    class FakeRawImage {
      data: Uint8ClampedArray | Uint8Array;
      width: number;
      height: number;
      channels: 1 | 2 | 3 | 4;
      static fromCanvas() {
        throw new Error("fromCanvas unsupported");
      }
      constructor(data: Uint8ClampedArray | Uint8Array, width: number, height: number, channels: 1 | 2 | 3 | 4) {
        this.data = data;
        this.width = width;
        this.height = height;
        this.channels = channels;
      }
    }

    const result = createRawImageFromHtmlImage(FakeRawImage, makeImage(4, 3)) as FakeRawImage;
    expect(result).toBeInstanceOf(FakeRawImage);
    expect(result.width).toBe(4);
    expect(result.height).toBe(3);
    expect(result.channels).toBe(4);
    expect(result.data).toBe(pixels);
  });

  it("returns null for read-only mocks so callers fall back to RawImage.read", () => {
    const read = vi.fn();
    expect(canDecodeRawImageViaCanvas({ read })).toBe(false);
    expect(createRawImageFromHtmlImage({ read }, makeImage(4, 3))).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
