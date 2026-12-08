import { createAnalysisAttemptId } from "../lib/analysisAttempt";
import { createFocusedScanCrop } from "../lib/focusCrop";
import { withSafeGuidance } from "../lib/safetyGuidance";
import { normalizeVehicleContext } from "../lib/vehicleContext";
import { prepareRetryFrame } from "../lib/retryFrame";
import {
  SCAN_CATEGORIES,
  type CapturedFrame,
  type IdentificationResult,
  type IsolatedObject,
  type ScanAnalysisState,
  type ScanCategory,
  type ScanPhoto,
  type SelectedPartReference,
} from "../types";
import { identifyCapturedFrame } from "./aiService";
import { getCloudSyncStatus } from "./cloudSync";
import { readCloudLookup } from "./cloudHistory";
import { getLookup, saveExistingLookup, scanStateFromLookup } from "./storage";
import { isEvidenceImage, validFocusBox } from "./visualEvidence";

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

export type ScenePartAnalysis = {
  result: IdentificationResult;
  scanState: ScanAnalysisState;
  reservedId: string;
  lookupId?: string;
};

export type InstantPartScanState = {
  scanState: ScanAnalysisState;
  reservedId: string;
};

function toClampedPartRectangle(object: IsolatedObject): SelectedPartReference["rectangle"] | null {
  if (!validFocusBox(object.focusBox)) return null;
  const { x, y, width, height } = object.focusBox;
  const rectangle = { x, y, width: Math.min(1 - x, width), height: Math.min(1 - y, height) };
  return rectangle.width > 0 && rectangle.height > 0 ? rectangle : null;
}

async function computePartIdentityHash(
  scan: ScanAnalysisState,
  frame: CapturedFrame,
  photoId: string,
  object: IsolatedObject,
  rectangle: SelectedPartReference["rectangle"],
  parentId?: string,
): Promise<string> {
  const identity = JSON.stringify([
    parentId ?? frame.imageBase64,
    scan.analysisAttemptId ?? null,
    frame.capturedAt,
    photoId,
    object.name,
    rectangle,
    scan.jobId ?? null,
    normalizeVehicleContext(scan.vehicleContext) ?? null,
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function buildInstantPartResult(
  parentResult: IdentificationResult,
  object: IsolatedObject,
  photoIds: readonly string[],
): IdentificationResult {
  const partName = object.name.trim() || parentResult.partName;
  const matchedCategory = (SCAN_CATEGORIES as readonly string[]).includes(object.category)
    ? (object.category as ScanCategory)
    : parentResult.scanCategory;
  const isSamePrimary = object.primary && partName.toLowerCase() === parentResult.partName.trim().toLowerCase();
  const matchedSceneObject = parentResult.sceneObjects?.find(
    (entry) => entry.name.trim().toLowerCase() === partName.toLowerCase(),
  );
  const regionLabel = matchedSceneObject?.regionLabel?.trim();
  const confidence = isSamePrimary
    ? parentResult.confidence
    : parentResult.confidence === "high"
      ? "medium"
      : parentResult.confidence;
  const allowedPhotos = new Set(photoIds);
  const photoReview = parentResult.photoReview && parentResult.photoReview.photos.every((photo) => allowedPhotos.has(photo.photoId))
    ? parentResult.photoReview
    : undefined;
  const conditionAssessment = isSamePrimary
    && parentResult.conditionAssessment
    && parentResult.conditionAssessment.observations.every((observation) =>
      observation.photoIds.every((id) => allowedPhotos.has(id)),
    )
    ? parentResult.conditionAssessment
    : undefined;
  const visibleObservations = isSamePrimary
    ? parentResult.visibleObservations
    : [
      `Selected ${partName}${regionLabel ? ` (${regionLabel})` : ""} from the saved ${parentResult.partName} scan.`,
      ...parentResult.visibleObservations,
    ];
  const evidence = isSamePrimary
    ? parentResult.evidence
    : [
      `Selected from parent scan: ${parentResult.partName}.`,
      ...parentResult.evidence,
    ];

  const derived: IdentificationResult = {
    ...parentResult,
    partName,
    scanCategory: matchedCategory,
    confidence,
    fitmentConfidence: isSamePrimary ? parentResult.fitmentConfidence : "needs_vehicle_context",
    primaryPart: {
      partName,
      confidence,
      scanCategory: matchedCategory,
      evidence,
    },
    whatItDoes: isSamePrimary
      ? parentResult.whatItDoes
      : `Selected component (${partName}) from the saved ${parentResult.partName} scan${regionLabel ? ` (${regionLabel})` : ""}. Ask a follow-up question or run a deep re-scan for part-specific detail.`,
    visibleObservations,
    evidence,
    ...(photoReview ? { photoReview } : { photoReview: undefined }),
    ...(conditionAssessment ? { conditionAssessment } : { conditionAssessment: undefined }),
  };

  return withSafeGuidance(derived);
}

/**
 * Builds a valid saved-part scan state from the already-captured photo, selected part box,
 * and parent scan findings without firing a second billable /api/identify request.
 */
export async function buildInstantPartScanState(
  scan: ScanAnalysisState,
  object: IsolatedObject,
  parentId?: string,
): Promise<InstantPartScanState | null> {
  if (!scan.result || !scan.frame || !isEvidenceImage(scan.frame.imageBase64)) {
    return null;
  }
  const rectangle = toClampedPartRectangle(object);
  if (!rectangle) {
    return null;
  }

  const photoId = scan.photos?.[0]?.id ?? "photo-1";
  const cropPhotoId = photoId === "selected-crop" ? "selected-crop-2" : "selected-crop";
  const hash = await computePartIdentityHash(scan, scan.frame, photoId, object, rectangle, parentId);

  // Reuse an existing deep re-scan or instant part chat for this exact part if already saved locally.
  const existingDeep = getLookup(`part-${hash}`);
  if (existingDeep?.result) {
    return { reservedId: existingDeep.id, scanState: scanStateFromLookup(existingDeep) };
  }
  const reservedId = `part-chat-${hash}`;
  const existingInstant = getLookup(reservedId);
  if (existingInstant?.result) {
    return { reservedId: existingInstant.id, scanState: scanStateFromLookup(existingInstant) };
  }

  const hasMask = object.focusMode !== "crop"
    && object.focusMode !== "full_frame"
    && isEvidenceImage(object.isolatedImageBase64);

  let cropImage: string | null = null;
  if (hasMask) {
    cropImage = object.isolatedImageBase64;
  } else if (object.focusMode !== "full_frame" && imageData(scan.frame.imageBase64)) {
    try {
      const cropped = await getScenePartPicture(scan.frame, object);
      if (isEvidenceImage(cropped)) {
        cropImage = cropped;
      }
    } catch {
      cropImage = null;
    }
  }

  const photos: ScanPhoto[] = cropImage
    ? [
      { ...scan.frame, id: photoId, label: "overview" },
      {
        imageBase64: cropImage,
        capturedAt: scan.frame.capturedAt,
        id: cropPhotoId,
        label: "close_up",
      },
    ]
    : [{ ...scan.frame, id: photoId, label: "overview" }];

  const selectedPart: SelectedPartReference = cropImage
    ? { photoId, rectangle, cropPhotoId }
    : { photoId, rectangle };

  const analyzedAt = new Date().toISOString();
  // Only validate inherited photo evidence against the unmodified original photoId,
  // never the synthetic selected-part crop.
  const result = buildInstantPartResult(scan.result, object, [photoId]);
  const scanState: ScanAnalysisState = {
    frame: scan.frame,
    photos,
    photoRelationship: scan.photoRelationship ?? "unknown",
    selectedPart,
    focusBox: { ...object.focusBox },
    focusMode: hasMask ? "mask" : object.focusMode === "full_frame" ? "full_frame" : "crop",
    ...(hasMask ? { isolatedImageBase64: object.isolatedImageBase64 } : {}),
    result,
    analysisAttemptId: scan.analysisAttemptId,
    analyzedAt,
    vehicleContext: scan.vehicleContext,
    ...(scan.jobId ? { jobId: scan.jobId } : {}),
    ...(scan.orgId ? { orgId: scan.orgId } : {}),
    provenance: {
      analysisSource: "cached_match",
      captureMode: scan.provenance?.captureMode ?? "upload",
      savedAt: analyzedAt,
    },
  };

  return { reservedId, scanState };
}

export async function analyzeScenePart(scan: ScanAnalysisState, object: IsolatedObject, stillCurrent: () => boolean,
  parentId?: string): Promise<ScenePartAnalysis | null> {
  if (!stillCurrent()) return null;
  if (!validFocusBox(object.focusBox)) throw new Error("Select a valid area in the original photo.");
  const original = await prepareRetryFrame(scan.frame);
  const photoId = scan.photos?.[0]?.id ?? "photo-1";
  const cropPhotoId = photoId === "photo-2" ? "selected-crop" : "photo-2";
  const rectangle = toClampedPartRectangle(object);
  if (!rectangle) throw new Error("Select a visible area inside the original photo.");
  const selectedPart = { photoId, rectangle, cropPhotoId };
  const reservedId = `part-${await computePartIdentityHash(scan, original, photoId, object, rectangle, parentId)}`;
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
  if (existing?.result) return { reservedId, lookupId: existing.id, result: existing.result, scanState: scanStateFromLookup(existing) };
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
  const result = await identifyCapturedFrame(original, photos[1], undefined, { selectedPart, vehicleContext: scan.vehicleContext,
    photos, photoRelationship: "unknown" });
  if (!stillCurrent()) return null;
  const analyzedAt = new Date().toISOString();
  return { result, reservedId, scanState: { frame: original, photos, photoRelationship: "unknown", selectedPart,
    focusBox: { ...object.focusBox }, focusMode: "crop", result, analysisAttemptId, analyzedAt, vehicleContext: scan.vehicleContext,
    provenance: { analysisSource: "ai_detection", captureMode: scan.provenance?.captureMode ?? "upload", savedAt: analyzedAt } } };
}
