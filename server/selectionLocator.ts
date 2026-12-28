import type { SelectedPartReference } from "../src/types/index.js";
import type { InspectionPhoto } from "./inspectionPhotos.shared.js";

// The detail crop can lose the row, hose run or mounting that distinguishes near-identical parts.
// Build a transient locator on the server. Only the saved original defines its pixels and coordinates.
export async function selectionLocator(original: InspectionPhoto, selected?: SelectedPartReference) {
  if (!selected?.cropPhotoId || selected.photoId !== original.id) return;
  const { x, y, width: w, height: h } = selected.rectangle;
  if (w * h > 0.05 || Math.max(w, h) > 0.3) return;

  const input = Buffer.from(original.base64, "base64");
  if (input.length < 12) return;
  const raster = original.mimeType === "image/jpeg" && input.readUIntBE(0, 3) === 0xffd8ff
    || original.mimeType === "image/png" && input.readUInt32BE(0) === 0x89504e47
    || original.mimeType === "image/webp" && input.toString("ascii", 0, 4) === "RIFF" && input.toString("ascii", 8, 12) === "WEBP";
  if (!raster) return;
  try {
    const { default: sharp } = await import("sharp");
    const image = sharp(input, { limitInputPixels: 16_000_000 });
    const { autoOrient: { width: W, height: H }, pages } = await image.metadata();
    if ((pages ?? 1) > 1 || Math.max(W, H) > 8192 || Math.min(W * w, H * h) < 8) return;
    const width = Math.round(W * Math.min(1, Math.max(0.32, 5 * w)));
    const height = Math.round(H * Math.min(1, Math.max(0.28, 4 * h)));
    const left = Math.max(0, Math.min(W - width, Math.round(W * (x + w / 2) - width / 2)));
    const top = Math.max(0, Math.min(H - height, Math.round(H * (y + h / 2) - height / 2)));
    const scale = 640 / Math.max(width, height);
    const outW = Math.round(width * scale), outH = Math.round(height * scale);
    if (Math.min(W * w, H * h) * scale < 8) return;
    const x1 = Math.max(1, (x * W - left) * scale - 3);
    const y1 = Math.max(1, (y * H - top) * scale - 3);
    const x2 = Math.min(outW - 1, ((x + w) * W - left) * scale + 3);
    const y2 = Math.min(outH - 1, ((y + h) * H - top) * scale + 3);
    const box = `x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}"`;
    const frame = Buffer.from(`<svg width="${outW}" height="${outH}" xmlns="http://www.w3.org/2000/svg" fill="none">
      <rect ${box} stroke="#0b262c" stroke-width="5"/><rect ${box} stroke="#00ffe1" stroke-width="3"/></svg>`);
    const view = await image.timeout({ seconds: 2 }).autoOrient().extract({ left, top, width, height })
      .resize(outW, outH, { fit: "fill" }).composite([{ input: frame }]).jpeg({ quality: 90 }).toBuffer();
    return view.toString("base64");
  } catch {
    // Optional aid. Keep the original detail and context if this file cannot be processed.
    return;
  }
}
