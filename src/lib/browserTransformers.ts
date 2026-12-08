import onnxWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

type BrowserTransformersModule = {
  env?: {
    backends?: {
      onnx?: {
        wasm?: {
          wasmPaths?: unknown;
        };
      };
    };
  };
};

export type RawImageClassLike =
  | ((new (data: Uint8ClampedArray | Uint8Array, width: number, height: number, channels: 1 | 2 | 3 | 4) => unknown) & {
      fromCanvas?: (canvas: HTMLCanvasElement) => unknown;
      read?: (input: string) => Promise<unknown>;
    })
  | {
      fromCanvas?: (canvas: HTMLCanvasElement) => unknown;
      read?: (input: string) => Promise<unknown>;
    };

export function configureSameOriginOnnxRuntime(transformers: BrowserTransformersModule) {
  if (!("env" in transformers)) return;
  const wasm = transformers.env?.backends?.onnx?.wasm;
  if (wasm) {
    // Pin the installed ONNX runtime binary as a Vite asset (supports both WebGPU and WASM EPs).
    // Clearing the CDN override alone leaves the dev optimizer looking beside its generated chunk.
    // Keep the bundled JS factory; only override the matching Asyncify binary.
    wasm.wasmPaths = { wasm: new URL(onnxWasmUrl, import.meta.url).href };
  }
}

export function canDecodeRawImageViaCanvas(rawImageClass: RawImageClassLike | null | undefined): boolean {
  return typeof rawImageClass === "function" || typeof rawImageClass?.fromCanvas === "function";
}

/**
 * Construct a transformers.js RawImage directly from an already-decoded HTMLImageElement
 * via an offscreen <canvas> so data: URLs never trigger CSP-restricted fetch("data:...").
 * Returns null in environments/mocks where neither RawImage.fromCanvas nor new RawImage() exists.
 */
export function createRawImageFromHtmlImage(
  rawImageClass: RawImageClassLike | null | undefined,
  image: HTMLImageElement,
): unknown | null {
  if (!canDecodeRawImageViaCanvas(rawImageClass) || typeof document === "undefined") {
    return null;
  }

  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (width <= 0 || height <= 0) {
    return null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }

  try {
    context.drawImage(image, 0, 0, width, height);
    if (typeof rawImageClass?.fromCanvas === "function") {
      try {
        const fromCanvas = rawImageClass.fromCanvas(canvas);
        if (fromCanvas != null) {
          return fromCanvas;
        }
      } catch {
        // Fall through to direct RGBA constructor if fromCanvas fails.
      }
    }
    if (typeof rawImageClass === "function") {
      const { data } = context.getImageData(0, 0, width, height);
      const rgba = data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data);
      return new rawImageClass(rgba, width, height, 4);
    }
  } catch {
    return null;
  }

  return null;
}
