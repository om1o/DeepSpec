type NormalizedTarget = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const CROP_PADDING = 0.03;
const MIN_CROP_SIZE = 48;

export function createFocusedScanCrop(imageBase64: string, target: NormalizedTarget, mode: "selection" | "camera" = "camera") {
  if (!isUsableTarget(target)) {
    return Promise.resolve(null);
  }

  return new Promise<string | null>((resolve) => {
    const image = new Image();
    const minSize = mode === "selection" ? 1 : MIN_CROP_SIZE;
    const timer = window.setTimeout(() => { image.onload = null; image.onerror = null; resolve(null); }, 5000);
    image.onload = () => {
      clearTimeout(timer);
      const width = getImageWidth(image);
      const height = getImageHeight(image);
      if (width < minSize || height < minSize) {
        resolve(null);
        return;
      }

      const crop = getCropRect(target, width, height, mode === "selection" ? 0 : CROP_PADDING);
      if (crop.width < minSize || crop.height < minSize) {
        resolve(null);
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = crop.width;
      canvas.height = crop.height;
      const context = canvas.getContext("2d");
      if (!context) {
        resolve(null);
        return;
      }

      try {
        context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
        resolve(canvas.toDataURL("image/jpeg", 0.9));
      } catch { resolve(null); }
    };
    image.onerror = () => { clearTimeout(timer); resolve(null); };
    image.src = imageBase64;
  });
}

function isUsableTarget(target: NormalizedTarget) {
  return (
    Number.isFinite(target.x)
    && Number.isFinite(target.y)
    && Number.isFinite(target.width)
    && Number.isFinite(target.height)
    && target.width > 0
    && target.height > 0
  );
}

function getCropRect(target: NormalizedTarget, imageWidth: number, imageHeight: number, padding: number) {
  const paddedWidth = target.width * (1 + padding * 2);
  const paddedHeight = target.height * (1 + padding * 2);
  const normalizedX = clamp(target.x - target.width * padding, 0, 1);
  const normalizedY = clamp(target.y - target.height * padding, 0, 1);
  const normalizedRight = clamp(normalizedX + paddedWidth, 0, 1);
  const normalizedBottom = clamp(normalizedY + paddedHeight, 0, 1);
  const x = Math.round(normalizedX * imageWidth);
  const y = Math.round(normalizedY * imageHeight);
  const width = Math.round(normalizedRight * imageWidth) - x;
  const height = Math.round(normalizedBottom * imageHeight) - y;

  return { x, y, width, height };
}

function getImageWidth(image: HTMLImageElement) {
  return image.naturalWidth || image.width;
}

function getImageHeight(image: HTMLImageElement) {
  return image.naturalHeight || image.height;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
