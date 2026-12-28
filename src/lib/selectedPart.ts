import type { Lookup, SelectedPartReference } from "../types/index.js";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const MAX_SCENE_COMPONENTS = 16;

/** One definition for the answer, scene labels and saved retries. */
export function isUnresolvedPartName(value: string) {
  const name = value.replace(/\s+/g, " ").trim();
  return !name || /\b(not a vehicle part|unknown component|unidentified|unknown object)\b/i.test(name)
    || /^(unknown(?: part| item)?|not identified)[.!?]?$/i.test(name);
}

/** Both centers must lie inside the other box. Touching edges are not enough. */
export function shareTargetCenter(a: SelectedPartReference["rectangle"], b: SelectedPartReference["rectangle"]) {
  return Math.abs((a.x + a.width / 2) - (b.x + b.width / 2)) < Math.min(a.width, b.width) / 2
    && Math.abs((a.y + a.height / 2) - (b.y + b.height / 2)) < Math.min(a.height, b.height) / 2;
}

export function normalizePartRectangle(value: unknown): SelectedPartReference["rectangle"] | undefined {
  if (!isRecord(value)) return undefined;
  const { x, y, width, height } = value;
  if (![x, y, width, height].every((n) => typeof n === "number" && Number.isFinite(n))
    || typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number"
    || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1 || y + height > 1) return undefined;
  return { x, y, width, height };
}

/** Selection coordinates always refer to the first original, never to its derived crop. */
export function normalizeSelectedPart(value: unknown, photoIds: string[]): SelectedPartReference | null {
  if (!isRecord(value) || typeof value.photoId !== "string" || value.photoId !== photoIds[0]
    || !value.photoId.trim() || value.photoId.length > 80 || new Set(photoIds).size !== photoIds.length) return null;
  const rectangle = normalizePartRectangle(value.rectangle);
  if (!rectangle) return null;
  if (value.cropPhotoId !== undefined && value.previousCropPhotoId !== undefined) return null;
  if (value.correctedAt !== undefined && (typeof value.correctedAt !== "string" || !Number.isFinite(Date.parse(value.correctedAt)))) return null;
  const crop = value.cropPhotoId !== undefined ? value.cropPhotoId : value.previousCropPhotoId;
  if (crop !== undefined && (typeof crop !== "string" || !crop.trim() || crop === value.photoId || !photoIds.includes(crop))) return null;
  return { photoId: value.photoId, rectangle,
    ...(typeof value.cropPhotoId === "string" ? { cropPhotoId: value.cropPhotoId } : {}),
    ...(typeof value.previousCropPhotoId === "string" ? { previousCropPhotoId: value.previousCropPhotoId } : {}),
    ...(typeof value.correctedAt === "string" ? { correctedAt: value.correctedAt } : {}) };
}

/** Moving the box cannot move an earlier answer or conversation with it. */
export function answerPredatesSelection(scan: Pick<Lookup, "analyzedAt" | "selectedPart">) {
  const edited = scan.selectedPart?.correctedAt;
  if (!edited) return Boolean(scan.selectedPart?.previousCropPhotoId);
  return !(Date.parse(scan.analyzedAt ?? "") > Date.parse(edited));
}

export function currentSelectionChat(scan: Pick<Lookup, "chatHistory" | "selectedPart">) {
  const edited = scan.selectedPart?.correctedAt;
  if (!edited) return scan.selectedPart?.previousCropPhotoId ? [] : scan.chatHistory;
  const after = Date.parse(edited);
  return scan.chatHistory.filter(message => Date.parse(message.timestamp) > after);
}
