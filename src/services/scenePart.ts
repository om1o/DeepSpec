import { createAnalysisAttemptId } from "../lib/analysisAttempt";
import { getAccountScope, isAccountScopeCurrent } from "../lib/accountScope";
import { answerPredatesSelection } from "../lib/selectedPart";
import { createFocusedScanCrop } from "../lib/focusCrop";
import { normalizeVehicleContext } from "../lib/vehicleContext";
import { prepareRetryFrame } from "../lib/retryFrame";
import type { CapturedFrame, IdentificationResult, IsolatedObject, ScanAnalysisState, ScanPhoto } from "../types";
import { identifyCapturedFrame } from "./aiService";
import { getCloudSyncStatus } from "./cloudSync";
import { readCloudLookup } from "./cloudHistory";
import { getLookup, saveExistingLookup, scanStateFromLookup } from "./storage";
import { validFocusBox } from "./visualEvidence";

const imageData = (src: string | null | undefined): src is string => Boolean(src && /^data:image\/(?:jpeg|png|webp);base64,\S+$/.test(src));

async function getScenePartPicture(frame: CapturedFrame, object: IsolatedObject): Promise<string | null> {
  if (object.focusMode === "full_frame") return null;
  if (object.focusMode !== "crop" && object.isolatedImageBase64) {
    if (object.isolatedImageBase64.startsWith("https://")) {
      try {
        const mask = await prepareRetryFrame({ ...frame, imageBase64: object.isolatedImageBase64 });
        return mask.imageBase64;
      } catch { /* The original still supports an exact rectangle crop. */ }
    } else if (imageData(object.isolatedImageBase64)) return object.isolatedImageBase64;
  }
  const { x, y, width, height } = object.focusBox;
  if (x === 0 && y === 0 && width === 1 && height === 1) return null;
  return createFocusedScanCrop(frame.imageBase64, object.focusBox, "selection");
}

type ScenePartAnalysis = {
  result: IdentificationResult;
  scanState: ScanAnalysisState;
  reservedId: string;
  lookupId?: string;
};

// Navigation can replace the card while the same scan is still running.
const analyzing = new Map<string, Promise<IdentificationResult>>();

export async function analyzeScenePart(scan: ScanAnalysisState, object: IsolatedObject, activeView: () => boolean,
  parentId?: string): Promise<ScenePartAnalysis | null> {
  const scope = getAccountScope();
  const stillCurrent = () => activeView() && isAccountScopeCurrent(scope);
  if (!stillCurrent()) return null;
  if (!validFocusBox(object.focusBox)) throw new Error("Select a valid area in the original photo.");
  const original = await prepareRetryFrame(scan.frame);
  const photoId = scan.photos?.[0]?.id ?? "photo-1";
  const cropPhotoId = photoId === "photo-2" ? "selected-crop" : "photo-2";
  const { x, y, width, height } = object.focusBox;
  const rectangle = { x, y, width: Math.min(1 - x, width), height: Math.min(1 - y, height) };
  if (rectangle.width <= 0 || rectangle.height <= 0) throw new Error("Select a visible area inside the original photo.");
  const selectedPart = { photoId, rectangle, cropPhotoId };
  const identity = JSON.stringify([parentId ?? original.imageBase64, scan.analysisAttemptId ?? null,
    original.capturedAt, photoId, object.name, rectangle, scan.jobId ?? null, normalizeVehicleContext(scan.vehicleContext) ?? null]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
  const reservedId = "part-" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (!stillCurrent()) return null;
  let existing = getLookup(reservedId);
  if (!existing && getCloudSyncStatus().configured) {
    const remote = await readCloudLookup(reservedId);
    if (!stillCurrent()) return null;
    if (!remote.ok) throw new Error(remote.message);
    if (remote.value) {
      const restored = saveExistingLookup(remote.value);
      if (!restored.ok) throw new Error(restored.message);
      existing = restored.value;
    }
  }
  if (existing?.result) {
    const part = existing.selectedPart;
    if (!part || part.photoId !== photoId || answerPredatesSelection(existing)
      || part.rectangle.x !== rectangle.x || part.rectangle.y !== rectangle.y
      || part.rectangle.width !== rectangle.width || part.rectangle.height !== rectangle.height) {
      throw new Error("This saved area changed. Open the edited result in Saved scans to review it before using another scan.");
    }
    return { reservedId, lookupId: existing.id, result: existing.result, scanState: scanStateFromLookup(existing) };
  }
  const imageBase64 = await getScenePartPicture(original, object);
  if (!stillCurrent()) return null;
  if (!imageData(imageBase64) || !imageData(original.imageBase64)) {
    throw new Error("This selected area is unavailable. Adjust the outline or retake the photo before analyzing this part.");
  }
  const photos: ScanPhoto[] = [
    { ...original, id: photoId, label: "overview" },
    { imageBase64, capturedAt: original.capturedAt, id: cropPhotoId, label: "close_up" },
  ];
  const analysisAttemptId = createAnalysisAttemptId();
  const key = scope.generation + ":" + reservedId;
  let request = analyzing.get(key);
  if (!request) {
    request = identifyCapturedFrame(original, photos[1], undefined, { selectedPart, vehicleContext: scan.vehicleContext,
      photos, photoRelationship: "unknown" }).finally(() => analyzing.delete(key));
    analyzing.set(key, request);
  }
  const result = await request;
  if (!stillCurrent()) return null;
  const analyzedAt = new Date().toISOString();
  return { result, reservedId, scanState: { frame: original, photos, photoRelationship: "unknown", selectedPart,
    focusBox: { ...object.focusBox }, focusMode: "crop", result, analysisAttemptId, analyzedAt, vehicleContext: scan.vehicleContext,
    provenance: { analysisSource: "ai_detection", captureMode: scan.provenance?.captureMode ?? "upload", savedAt: analyzedAt } } };
}
