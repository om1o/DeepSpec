import { isUnresolvedPartName, MAX_SCENE_COMPONENTS, normalizePartRectangle, shareTargetCenter } from "../lib/selectedPart";
import type { CandidateMatch, CandidatePart, CapturedFrame, ChatMessage, Confidence, CustomerVisibleReport, EvidenceRegion, FitmentConfidence, IdentificationResult, IdentifyModelRun, IdentifyProvider, Lookup, PartMeasurement, PossibleVehicleContext, Rating, ScanAnalysisSource, ScanAnalysisState, ScanCaptureMode, ScanCategory, SceneObject, ScanProvenance, ScanQualityFailureReason, ScanQualitySnapshot, ShopReviewStatus, ShopVehicleContext, SourceLink, TrainingStatus, VisualFocusBox, VisualFocusMode } from "../types";

import type { PartInspectionDraft } from "../types";
import { normalizePartInspection, withLatestInspection } from "../lib/partInspection";
import { normalizeConditionAssessment } from "../lib/conditionAssessment";
import { normalizePhotoReview } from "../lib/photoReview";
import { normalizeVehicleContext, vehicleContextsMatch } from "../lib/vehicleContext";
import { withSafeGuidance } from "../lib/safetyGuidance";
import { accountStorageKey, getAccountScope, isAccountScopeCurrent, type AccountScope } from "../lib/accountScope";
import { inspectionDraftKey } from "./inspectionDraft";
import { isEvidenceImage, normalizeVisualEvidence } from "./visualEvidence";
import { correctScanSelection, visualSelectionSourceMatches } from "../lib/visualSelection";
import { photoRelationshipOrUnknown, sanitizeSelectionInput, selectionInputFields } from "../lib/photoRelationship";

export const LOOKUPS_STORAGE_KEY = "deep-spec:lookups";
export const MAX_SAVED_LOOKUPS = 50;
export const DEVICE_SCAN_LIMIT_MESSAGE = `Device limit reached (${MAX_SAVED_LOOKUPS} scans). Export records, then remove a device record in Saved scans before scanning again. Existing records are preserved.`;
const MAX_CHAT_MESSAGES = 40;
const CHAT_KEY = (id: string) => `deep-spec:chat:${id}`;
const LOOKUPS_CHANGED = "deep-spec:lookups-changed";

export function subscribeToLookupChanges(listener: () => void): () => void {
  const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
  const onLocalChange = (event: Event) => { if ((event as CustomEvent<string>).detail === key) listener(); };
  const onStorageChange = (event: StorageEvent) => { if (event.storageArea === localStorage && (event.key === key || event.key === null)) listener(); };
  window.addEventListener(LOOKUPS_CHANGED, onLocalChange);
  window.addEventListener("storage", onStorageChange);
  return () => {
    window.removeEventListener(LOOKUPS_CHANGED, onLocalChange);
    window.removeEventListener("storage", onStorageChange);
  };
}

type StorageResult<T> =
  | {
      ok: true;
      value: T;
    }
  | {
      ok: false;
      message: string;
      value: T;
    };

export function createLookup(scanState: ScanAnalysisState, reservedId?: string): StorageResult<Lookup> {
  const createdAt = new Date().toISOString();
  const evidence = normalizeVisualEvidence(scanState);
  const lookup: Lookup = {
    id: reservedId ?? createId(),
    createdAt,
    frame: scanState.frame,
    ...(normalizeVisualFocusBox(scanState.focusBox) ? { focusBox: normalizeVisualFocusBox(scanState.focusBox) } : {}),
    ...(isVisualFocusMode(scanState.focusMode) ? { focusMode: scanState.focusMode } : {}),
    ...(cleanImageDataUrl(scanState.isolatedImageBase64) ? { isolatedImageBase64: cleanImageDataUrl(scanState.isolatedImageBase64) } : {}),
    ...evidence,
    result: withValidatedConditionAssessment(scanState.result, evidencePhotoIds(evidence?.photos, scanState.frame)),
    analysisAttemptId: cleanTextValue(scanState.analysisAttemptId, 160) || undefined,
    ...(scanState.errorCode && scanState.analysisAttemptId ? { analysisFailures: [{
      attemptId: scanState.analysisAttemptId, errorCode: scanState.errorCode,
      errorMessage: scanState.errorMessage ?? "Analysis failed", attemptedAt: scanState.analyzedAt ?? createdAt,
    }] } : {}),
    errorMessage: scanState.errorMessage,
    errorCode: scanState.errorCode,
    analyzedAt: scanState.analyzedAt,
    scanQuality: scanState.scanQuality,
    rating: null,
    correction: null,
    notes: "",
    scanCategory: categorizeScan(scanState.result),
    trainingLabel: scanState.result?.partName ?? "unlabeled",
    trainingStatus: "raw_unreviewed",
    chatHistory: [],
    provenance: normalizeScanProvenance(scanState.provenance, createdAt),
    ...(normalizeCustomerVisibleReport(scanState.customerVisibleReport) ? { customerVisibleReport: normalizeCustomerVisibleReport(scanState.customerVisibleReport) } : {}),
    ...(cleanTextValue(scanState.jobId, 120) ? { jobId: cleanTextValue(scanState.jobId, 120) } : {}),
    ...(cleanTextValue(scanState.orgId, 120) ? { orgId: cleanTextValue(scanState.orgId, 120) } : {}),
    ...(isShopReviewStatus(scanState.reviewStatus) ? { reviewStatus: scanState.reviewStatus } : scanState.jobId ? { reviewStatus: "needs_review" as const } : {}),
    ...(cleanTextValue(scanState.technicianUserId, 120) ? { technicianUserId: cleanTextValue(scanState.technicianUserId, 120) } : {}),
    ...(normalizeShopVehicleContext(scanState.vehicleContext) ? { vehicleContext: normalizeShopVehicleContext(scanState.vehicleContext) } : {}),
  };

  if (!evidence) return { ok: false, value: { ...lookup, photos: scanState.photos, photoRelationship: scanState.photoRelationship, selectedPart: scanState.selectedPart, isolatedObjects: scanState.isolatedObjects }, message: "Photo evidence could not be saved safely. Keep this scan open and retry." };
  if (reservedId !== undefined && !/^[a-zA-Z0-9._:-]{1,160}$/.test(reservedId)) {
    return { ok: false, value: lookup, message: "This saved component draft has an invalid scan reference. Its photos were kept for recovery." };
  }
  const read = readLookups();
  if (!read.ok) return { ok: false, message: read.message, value: lookup };
  const existing = reservedId ? read.value.find((item) => item.id === reservedId) : undefined;
  if (existing) {
    const samePhotos = existing.photos && lookup.photos
      ? existing.photos.length === lookup.photos.length && existing.photos.every((photo, index) => {
        const other = lookup.photos![index];
        return photo.id === other.id && photo.label === other.label && photo.capturedAt === other.capturedAt && photo.imageBase64 === other.imageBase64;
      }) : !existing.photos && !lookup.photos && existing.frame.imageBase64 === lookup.frame.imageBase64 && existing.frame.capturedAt === lookup.frame.capturedAt;
    const sameContext = vehicleContextsMatch(existing.vehicleContext, lookup.vehicleContext) && existing.jobId === lookup.jobId
      && photoRelationshipOrUnknown(existing.photoRelationship) === photoRelationshipOrUnknown(lookup.photoRelationship)
      && JSON.stringify(existing.selectedPart) === JSON.stringify(lookup.selectedPart);
    return samePhotos && sameContext ? { ok: true, value: existing }
      : { ok: false, value: lookup, message: "This component draft refers to different saved photos, their relationship, vehicle details or a shop job. The saved scan was preserved; reopen the component map." };
  }
  const lookups = [lookup, ...read.value];
  const writeResult = writeLookups(lookups);

  return writeResult.ok ? { ok: true, value: lookup } : { ok: false, message: writeResult.message, value: lookup };
}

export function saveExistingLookup(lookup: Lookup, retryState?: ScanAnalysisState | null): StorageResult<Lookup> {
  const lookupEvidence = normalizeVisualEvidence(lookup);
  if (!lookupEvidence || (retryState && !normalizeVisualEvidence(retryState))) {
    return { ok: false, value: lookup, message: "Photo evidence could not be saved safely. The existing scan and original photos were preserved." };
  }
  const read = readLookups();
  if (!read.ok) return { ok: false, message: read.message, value: lookup };
  const lookups = read.value;
  const local = lookups.find((entry) => entry.id === lookup.id);
  const existing = local ? withLatestInspection(local, lookup) : lookup;
  if (retryState?.result && local && JSON.stringify(local.selectedPart) !== JSON.stringify(lookupEvidence.selectedPart)) {
    return { ok: false, value: existing, message: "The selected part changed while this analysis was running. The newer selection and original photos were preserved; reopen the scan before retrying." };
  }
  if (retryState?.result
    && photoRelationshipOrUnknown(retryState.photoRelationship) !== photoRelationshipOrUnknown(existing.photoRelationship)) {
    return { ok: false, value: existing, message: "The photo relationship changed since this analysis. The saved scan and original photos were preserved; reopen the scan before retrying." };
  }
  if (retryState?.result && !normalizeVisualEvidence({ ...existing, ...retryState, photoRelationship: existing.photoRelationship })) {
    return { ok: false, value: existing, message: "The selected part no longer refers to these photos. The existing scan and original photos were preserved; reopen the scan before retrying." };
  }
  const saved = { ...withRetriedLookupResult(existing, retryState), cloudSave: undefined };
  const write = writeLookups(local
    ? lookups.map((entry) => entry.id === saved.id ? saved : entry)
    : [saved, ...lookups]);
  return write.ok ? { ok: true, value: saved } : { ok: false, value: saved, message: write.message };
}

// Retry replaces the model answer. Keep the user's geometry, corrections and original cutouts.
export function retryObjects(scan: Pick<ScanAnalysisState, "selectedPart" | "isolatedObjects">, result?: IdentificationResult) {
  const box = scan.selectedPart?.rectangle;
  if (!box || !result || !isUnresolvedPartName(result.partName)) return scan.isolatedObjects;
  return scan.isolatedObjects?.map(object => object.primary || shareTargetCenter(box, object.focusBox)
    ? { ...object, name: result.partName, category: "unknown" }
    : object);
}

export function withRetriedLookupResult(existing: Lookup, retryState?: ScanAnalysisState | null): Lookup {
  // Rendering an invalid retry must not replace retained evidence or its result.
  // The save boundary reports the invalid metadata without writing either record.
  if (retryState && (!normalizeVisualEvidence(retryState) || (retryState.result
    && photoRelationshipOrUnknown(retryState.photoRelationship) !== photoRelationshipOrUnknown(existing.photoRelationship)))) return existing;
  const retryEvidence = retryState?.result ? normalizeVisualEvidence({ ...existing, ...retryState, photoRelationship: existing.photoRelationship }) : null;
  if (retryState?.result && !retryEvidence) return existing;
  // A cloud-only retry lives in screen state until Save; retain the original
  // record's identity and human work while replacing the failed AI attempt.
  const updated = retryState?.result ? {
    ...existing,
    frame: retryState.frame ?? existing.frame,
    ...retryEvidence,
    isolatedObjects: retryObjects(retryEvidence ?? existing, retryState.result),
    result: retryState.result,
    analysisAttemptId: retryState.analysisAttemptId,
    analyzedAt: retryState.analyzedAt ?? new Date().toISOString(),
    errorCode: undefined,
    errorMessage: undefined,
    scanCategory: categorizeScan(retryState.result, existing.correction ?? undefined),
    trainingLabel: getTrainingLabel(retryState.result, existing.correction),
    trainingStatus: getTrainingStatus(existing.rating, existing.correction),
    provenance: normalizeScanProvenance({ ...existing.provenance, ...retryState.provenance }, existing.createdAt),
  } : existing;
  const evidence = normalizeVisualEvidence(updated);
  return { ...updated, result: withValidatedConditionAssessment(updated.result, evidencePhotoIds(evidence?.photos, updated.frame)) };
}

export function saveLookupInspection(id: string, draft: PartInspectionDraft, cloudLookup?: Lookup): StorageResult<Lookup | null> {
  const read = readLookups();
  if (!read.ok) return { ok: false, message: read.message, value: null };
  const lookups = read.value;
  const existing = lookups.find((lookup) => lookup.id === id)
    ?? (cloudLookup?.id === id ? normalizeLookup(cloudLookup) : null);
  if (!existing) return { ok: false, value: null, message: "Saved scan not found." };
  const inspection = normalizePartInspection({ ...draft, inspectedAt: new Date().toISOString() });
  if (!inspection) return { ok: false, value: existing, message: "Complete the inspection and supporting evidence before saving." };
  const updated = { ...existing, inspection, cloudSave: undefined };
  const write = writeLookups(lookups.some((lookup) => lookup.id === id)
    ? lookups.map((lookup) => lookup.id === id ? updated : lookup)
    : [updated, ...lookups]);
  return write.ok ? { ok: true, value: updated } : { ok: false, value: existing, message: write.message };
}

export function updateLookupVisualSelection(id: string, focusBox: VisualFocusBox, objectIndex: number | null, expected: ScanAnalysisState): StorageResult<Lookup | null> {
  const read = readLookups();
  if (!read.ok) return { ok: false, value: null, message: read.message };
  const existing = read.value.find((lookup) => lookup.id === id);
  if (!existing) return { ok: false, value: null, message: "Saved scan not found." };
  if (!visualSelectionSourceMatches(existing, expected, { lookupId: id })) {
    return { ok: false, value: existing, message: "The saved photo or selected parts changed while you were editing. Reopen the scan before correcting the area. The newer version was kept." };
  }
  let updated: Lookup;
  try { updated = { ...correctScanSelection(existing, focusBox, objectIndex), cloudSave: undefined }; }
  catch (error) { return { ok: false, value: existing, message: error instanceof Error ? error.message : "Selection could not be saved." }; }
  const write = writeLookups(read.value.map((lookup) => lookup.id === id ? updated : lookup));
  return write.ok ? { ok: true, value: updated } : { ok: false, value: existing, message: write.message };
}

export function getLookups(): Lookup[] {
  return readLookups().value;
}

// Mutations must distinguish an empty history from an unreadable history.
export function readLookups(): StorageResult<Lookup[]> {
  const unreadable: StorageResult<Lookup[]> = {
    ok: false, value: [],
    message: "Saved scans could not be read safely on this device. Existing data was left unchanged. Try reopening DeepSpec; if it continues, keep this browser data and get help recovering it.",
  };
  try {
    if (!hasLocalStorage()) return unreadable;
    const rawLookups = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    if (rawLookups === null) return { ok: true, value: [] };
    const parsed = JSON.parse(rawLookups) as unknown;
    if (!Array.isArray(parsed)) return unreadable;
    const lookups = parsed.map(normalizeLookup);
    if (lookups.some((lookup) => lookup === null)) return unreadable;
    return { ok: true, value: lookups as Lookup[] };
  } catch {
    return unreadable;
  }
}

// Detection never exposes records in the account history or claims ownership.
export type LegacyScanRecovery = {
  scope: AccountScope;
  raw: string;
  chats: Record<string, string>;
  count: number;
  importable: boolean;
};

export function detectLegacyScans(): StorageResult<LegacyScanRecovery | null> {
  try {
    const raw = localStorage.getItem(LOOKUPS_STORAGE_KEY);
    if (raw === null) return { ok: true, value: null };
    const recovery: LegacyScanRecovery = { scope: getAccountScope(), raw, chats: Object.create(null) as Record<string, string>, count: 0, importable: false };
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return { ok: true, value: recovery };
      // Include separate old chat records in recovery and the lossless backup.
      for (const entry of parsed) {
        if (isRecord(entry) && typeof entry.id === "string") {
          const chat = localStorage.getItem(CHAT_KEY(entry.id));
          if (chat !== null) recovery.chats[entry.id] = chat;
        }
      }
      const records = parsed.map(normalizeLookup);
      recovery.count = records.length;
      recovery.importable = records.length > 0 && records.every((record, index) =>
        record !== null && (!parsed[index].result || record.result !== undefined))
        && new Set(records.map((record) => record?.id)).size === records.length
        && Object.values(recovery.chats).every((chat) => {
          const messages: unknown = JSON.parse(chat);
          return Array.isArray(messages) && messages.every((message) => normalizeChatMessage(message) !== null);
        });
    } catch {
      // Malformed data can still be downloaded byte-for-byte for recovery.
    }
    return { ok: true, value: recovery };
  } catch {
    return { ok: false, value: null, message: "Older device scans could not be read. Keep this browser data and try again." };
  }
}

export function importLegacyScans(recovery: LegacyScanRecovery, ownerConfirmed: boolean): StorageResult<Lookup[]> {
  const failed = (message: string): StorageResult<Lookup[]> => ({ ok: false, value: [], message });
  if (!ownerConfirmed || !isAccountScopeCurrent(recovery.scope)) {
    return failed("Confirm ownership in the same signed-in account before importing older scans.");
  }
  const fresh = detectLegacyScans();
  if (!fresh.ok || !fresh.value || fresh.value.raw !== recovery.raw
    || JSON.stringify(fresh.value.chats) !== JSON.stringify(recovery.chats)) {
    return failed("Older device records changed or could not be read. Review recovery again; nothing was imported.");
  }
  if (!fresh.value.importable) return failed("Older device records are damaged or unsupported. Download a backup for recovery; the originals are preserved.");
  const current = readLookups();
  if (!current.ok) return current;
  const imported = (JSON.parse(recovery.raw) as unknown[]).map((entry) => {
    const record = normalizeLookup(entry)!;
    // Separate identity prevents a legacy row from overwriting an existing cloud
    // or device scan. Old account/shop associations and receipts are not trusted.
    return {
      ...record,
      id: `recovered-legacy:${record.id}`,
      chatHistory: recovery.chats[record.id] ? normalizeChatHistory(JSON.parse(recovery.chats[record.id])) : record.chatHistory,
      cloudRevision: undefined, cloudSave: undefined,
      jobId: undefined, orgId: undefined, technicianUserId: undefined, reviewStatus: undefined,
    };
  });
  if (imported.some((record) => current.value.some((existing) => existing.id === record.id))) {
    return failed("These older scans were already imported or their recovery IDs are in use. Existing scans were left unchanged; download a backup if needed.");
  }
  if (!isAccountScopeCurrent(recovery.scope)) return failed("Account changed. Review recovery again.");
  const written = writeLookups([...imported, ...current.value]);
  if (!written.ok) return failed(written.message);
  // Retain the legacy source even after success so it remains a recovery backup.
  return { ok: true, value: imported };
}

export function getLookup(id: string, lookups: Lookup[] = getLookups()): Lookup | null {
  const lookup = lookups.find((l) => l.id === id) ?? null;
  if (!lookup) return null;
  return mergeLookupChatHistory(lookup);
}

// Patch the current row, never a stale upload snapshot or a deleted record.
export function recordCloudSaveAttempt(id: string, receipt: NonNullable<Lookup["cloudSave"]>, expectedAttemptId?: string): boolean {
  const read = readLookups();
  if (!read.ok) return false;
  const lookups = read.value;
  const current = lookups.find((lookup) => lookup.id === id);
  if (!current || (expectedAttemptId && current.cloudSave?.attemptId !== expectedAttemptId)) return false;
  return writeLookups(lookups.map((lookup) => lookup.id === id ? { ...lookup, cloudSave: receipt } : lookup)).ok;
}

// Advance only this device's known base. In-flight local edits keep that base
// even when they invalidate the save receipt; never replace their content.
export function recordCloudRevision(id: string, expected: number | undefined, revision: number): boolean {
  const read = readLookups();
  if (!read.ok) return false;
  const current = read.value.find((lookup) => lookup.id === id);
  if (!current || current.cloudRevision !== expected) return false;
  return writeLookups(read.value.map((lookup) => lookup.id === id ? { ...lookup, cloudRevision: revision } : lookup)).ok;
}

export function updateLookup(
  id: string,
  patch: Partial<Pick<Lookup, "rating" | "correction" | "notes">>,
): StorageResult<Lookup | null> {
  const read = readLookups();
  if (!read.ok) return { ok: false, message: read.message, value: null };
  const lookups = read.value;
  const index = lookups.findIndex((lookup) => lookup.id === id);

  if (index === -1) {
    return { ok: false, message: "This saved scan was not found.", value: null };
  }

  const patchData = sanitizePatch(patch);
  const updatedLookup = {
    ...lookups[index],
    ...patchData,
    cloudSave: undefined,
  };
  updatedLookup.trainingStatus = getTrainingStatus(updatedLookup.rating, updatedLookup.correction);
  updatedLookup.trainingLabel = getTrainingLabel(updatedLookup.result, updatedLookup.correction);
  updatedLookup.scanCategory = categorizeScan(updatedLookup.result, updatedLookup.correction ?? undefined);
  updatedLookup.reviewStatus = getShopReviewStatus(updatedLookup);

  const updatedLookups = [...lookups];
  updatedLookups[index] = updatedLookup;

  const writeResult = writeLookups(updatedLookups);
  return writeResult.ok
    ? { ok: true, value: updatedLookup }
    : { ok: false, message: writeResult.message, value: updatedLookup };
}

export function updateLookupResult(
  id: string,
  result: IdentificationResult,
  provenance?: Partial<ScanProvenance>,
  frame?: CapturedFrame,
  expectedSelection?: Pick<Lookup, "selectedPart">,
): StorageResult<Lookup | null> {
  const read = readLookups();
  if (!read.ok) return { ok: false, message: read.message, value: null };
  const lookups = read.value;
  const index = lookups.findIndex((lookup) => lookup.id === id);

  if (index === -1) {
    return { ok: false, message: "This saved scan was not found.", value: null };
  }

  const existing = lookups[index];
  if (expectedSelection !== undefined) {
    const expectedEvidence = normalizeVisualEvidence({ ...existing, selectedPart: expectedSelection.selectedPart });
    if (!expectedEvidence || JSON.stringify(existing.selectedPart) !== JSON.stringify(expectedEvidence.selectedPart)) {
      return { ok: false, value: existing, message: "The selected part changed while this analysis was running. The newer selection and original photos were preserved; reopen the scan before retrying." };
    }
  }
  const updatedLookup: Lookup = {
    ...existing,
    frame: frame ?? existing.frame,
    cloudSave: undefined,
    isolatedObjects: retryObjects(existing, result),
    result: withValidatedConditionAssessment(result, evidencePhotoIds(existing.photos, frame ?? existing.frame)),
    analysisAttemptId: result.modelRun?.runId,
    errorMessage: undefined,
    errorCode: undefined,
    analyzedAt: new Date().toISOString(),
    scanQuality: existing.scanQuality,
    scanCategory: categorizeScan(result, existing.correction ?? undefined),
    trainingLabel: getTrainingLabel(result, existing.correction),
    trainingStatus: getTrainingStatus(existing.rating, existing.correction),
    provenance: normalizeScanProvenance({
      ...existing.provenance,
      ...provenance,
    }, existing.createdAt),
    customerVisibleReport: existing.customerVisibleReport,
    jobId: existing.jobId,
    orgId: existing.orgId,
    reviewStatus: getShopReviewStatus(existing),
    technicianUserId: existing.technicianUserId,
    vehicleContext: existing.vehicleContext,
  };

  const updatedLookups = [...lookups];
  updatedLookups[index] = updatedLookup;

  const writeResult = writeLookups(updatedLookups);
  return writeResult.ok
    ? { ok: true, value: updatedLookup }
    : { ok: false, message: writeResult.message, value: updatedLookup };
}


export function recordLookupAnalysisFailure(id: string, failure: NonNullable<Lookup["analysisFailures"]>[number], cloudLookup?: Lookup): StorageResult<Lookup | null> {
  const read = readLookups();
  if (!read.ok) return { ok: false, message: read.message, value: null };
  const lookups = read.value;
  const local = lookups.find((lookup) => lookup.id === id);
  const existing = local ?? (cloudLookup?.id === id ? normalizeLookup(cloudLookup) : null);
  if (!existing) return { ok: false, message: "This saved scan was not found.", value: null };
  const updated = { ...existing, cloudSave: undefined, analysisFailures: [...(existing.analysisFailures ?? []), failure] };
  const write = writeLookups(local ? lookups.map((lookup) => lookup.id === id ? updated : lookup) : [updated, ...lookups]);
  return write.ok ? { ok: true, value: updated } : { ok: false, message: write.message, value: updated };
}

export function createChatMessage(role: ChatMessage["role"], content: string): ChatMessage {
  return {
    id: createId(),
    role,
    content: cleanChatContent(role, content),
    timestamp: new Date().toISOString(),
  };
}

function cleanChatContent(role: ChatMessage["role"], content: string) {
  return role === "user"
    ? cleanText(content, 500)
    : content.replace(/\r\n?/g, "\n").split("\n").map((line) => line.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 6000);
}

export function appendChatMessages(id: string, messages: ChatMessage[]): StorageResult<Lookup | null> {
  const scope = getAccountScope();
  const read = readLookups();
  if (!read.ok) return { ok: false, message: read.message, value: null };
  const lookups = read.value;
  const index = lookups.findIndex((storedLookup) => storedLookup.id === id);
  if (index === -1) {
    return { ok: false, message: "This saved scan was not found.", value: null };
  }
  const lookup = mergeLookupChatHistory(lookups[index]);

  const cleanMessages = messages.map(normalizeChatMessage).filter((message): message is ChatMessage => Boolean(message));
  if (cleanMessages.length === 0) {
    return { ok: true, value: lookup };
  }

  const updatedHistory = mergeChatMessages(lookup.chatHistory, cleanMessages);
  const updatedLookup: Lookup = { ...lookup, chatHistory: updatedHistory, cloudSave: undefined };
  const updatedLookups = [...lookups];
  updatedLookups[index] = updatedLookup;

  const lookupWriteResult = writeLookups(updatedLookups);
  if (!lookupWriteResult.ok) {
    return { ok: false, message: lookupWriteResult.message, value: updatedLookup };
  }

  // The primary write notifies subscribers synchronously; one may sign out or
  // switch accounts. Never write the old exchange under the new account's key.
  if (!isAccountScopeCurrent(scope)) {
    return { ok: false, message: "Your account changed. Reopen this scan to continue.", value: null };
  }

  const chatWriteResult = writeChatHistory(id, updatedHistory);
  if (!chatWriteResult.ok) {
    try {
      localStorage.removeItem(accountStorageKey(CHAT_KEY(id)));
    } catch {
      // Fall back to the parent lookup record if the per-scan chat key cannot be updated.
    }
    return { ok: false, message: chatWriteResult.message, value: updatedLookup };
  }

  return { ok: true, value: updatedLookup };
}

export function deleteLookup(id: string): StorageResult<boolean> {
  const read = readLookups();
  if (!read.ok) return { ok: false, message: read.message, value: false };
  const existing = read.value;
  const next = existing.filter((lookup) => lookup.id !== id);

  if (next.length === existing.length) {
    return { ok: false, message: "This saved scan was already deleted.", value: false };
  }

  // A synchronous change listener may sign out or switch accounts during the write.
  const related = [[accountStorageKey(CHAT_KEY(id)), "chat history"], [inspectionDraftKey(id), "inspection draft"]] as const;
  const writeResult = writeLookups(next);
  if (!writeResult.ok) return { ok: false, message: writeResult.message, value: false };
  const retained: string[] = [];
  for (const [key, label] of related) {
    try { localStorage.removeItem(key); } catch { retained.push(label); }
  }
  return retained.length
    ? { ok: false, value: true, message: `Scan removed from this device, but its ${retained.join(" and ")} could not be removed.` }
    : { ok: true, value: true };
}

export function scanStateFromLookup(lookup: Lookup): ScanAnalysisState {
  return {
    analysisAttemptId: lookup.analysisAttemptId,
    frame: lookup.frame,
    photos: lookup.photos,
    photoRelationship: lookup.photoRelationship,
    selectedPart: lookup.selectedPart,
    isolatedObjects: lookup.isolatedObjects,
    focusBox: lookup.focusBox,
    focusMode: lookup.focusMode,
    isolatedImageBase64: lookup.isolatedImageBase64,
    result: lookup.result,
    errorMessage: lookup.errorMessage,
    errorCode: lookup.errorCode,
    analyzedAt: lookup.analyzedAt,
    scanQuality: lookup.scanQuality,
    provenance: lookup.provenance,
    customerVisibleReport: lookup.customerVisibleReport,
    jobId: lookup.jobId,
    orgId: lookup.orgId,
    reviewStatus: lookup.reviewStatus,
    technicianUserId: lookup.technicianUserId,
    vehicleContext: lookup.vehicleContext,
  };
}

function mergeLookupChatHistory(lookup: Lookup): Lookup {
  if (!hasLocalStorage()) return lookup;
  try {
    const raw = localStorage.getItem(accountStorageKey(CHAT_KEY(lookup.id)));
    if (!raw) return lookup;
    const parsed = JSON.parse(raw) as unknown;
    const chatHistory = normalizeChatHistory(parsed);
    if (chatHistory.length === 0) return lookup;
    // A failed auxiliary write (and failed cleanup) can leave an older copy.
    // Keep both histories, with the primary row winning by message ID.
    return { ...lookup, chatHistory: mergeChatMessages(chatHistory, lookup.chatHistory) };
  } catch {
    return lookup;
  }
}

function mergeChatMessages(previous: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  return [...new Map([...previous, ...incoming].map((message) => [message.id, message])).values()].slice(-MAX_CHAT_MESSAGES);
}

function writeChatHistory(id: string, history: ChatMessage[]): StorageResult<ChatMessage[]> {
  if (!hasLocalStorage()) {
    return { ok: false, message: "Saved scans are not available in this browser.", value: history };
  }
  try {
    localStorage.setItem(accountStorageKey(CHAT_KEY(id)), JSON.stringify(history));
    return { ok: true, value: history };
  } catch (error) {
    return {
      ok: false,
      message: isQuotaError(error)
        ? "Your device storage is full. Delete older saved scans, then try again."
        : "Deep Spec could not save this scan on this device.",
      value: history,
    };
  }
}

function writeLookups(lookups: Lookup[]): StorageResult<Lookup[]> {
  if (lookups.length > MAX_SAVED_LOOKUPS) {
    return { ok: false, message: DEVICE_SCAN_LIMIT_MESSAGE, value: lookups };
  }

  if (!hasLocalStorage()) {
    return {
      ok: false,
      message: "Saved scans are not available in this browser.",
      value: lookups,
    };
  }

  try {
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const stored = lookups.map(sanitizeSelectionInput);
    localStorage.setItem(key, JSON.stringify(stored));
    window.dispatchEvent(new CustomEvent(LOOKUPS_CHANGED, { detail: key }));
    return { ok: true, value: stored };
  } catch (error) {
    return {
      ok: false,
      message: isQuotaError(error)
        ? "Your device storage is full. Delete older saved scans, then try again."
        : "Deep Spec could not save this scan on this device.",
      value: lookups,
    };
  }
}

function sanitizePatch(patch: Partial<Pick<Lookup, "rating" | "correction" | "notes">>) {
  const sanitized: Partial<Pick<Lookup, "rating" | "correction" | "notes">> = {};

  if ("rating" in patch && isRating(patch.rating)) {
    sanitized.rating = patch.rating;
  }

  if ("correction" in patch) {
    sanitized.correction = typeof patch.correction === "string" ? patch.correction.slice(0, 240) : null;
  }

  if ("notes" in patch && typeof patch.notes === "string") {
    sanitized.notes = patch.notes.slice(0, 500);
  }

  return sanitized;
}

export function normalizeLookup(value: unknown): Lookup | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const lookup = value as Partial<Lookup>;
  if (
    typeof lookup.id !== "string" ||
    typeof lookup.createdAt !== "string" ||
    typeof lookup.frame?.imageBase64 !== "string" ||
    typeof lookup.frame?.capturedAt !== "string"
  ) {
    return null;
  }

  const rating = isRating(lookup.rating) ? lookup.rating : null;
  const correction = typeof lookup.correction === "string" ? lookup.correction : null;
  const notes = typeof lookup.notes === "string" ? lookup.notes : "";
  const evidence = normalizeVisualEvidence(lookup);
  if (!evidence) return null;
  const result = normalizeStoredIdentificationResult(lookup.result, evidencePhotoIds(evidence.photos, lookup.frame), correction ?? undefined);
  const scanQuality = normalizeScanQualitySnapshot(lookup.scanQuality);
  const scanCategory = isScanCategory(lookup.scanCategory) ? lookup.scanCategory : categorizeScan(result, correction ?? undefined);
  const trainingStatus = isTrainingStatus(lookup.trainingStatus)
    ? lookup.trainingStatus
    : getTrainingStatus(rating, correction);

  return {
    inspection: normalizePartInspection(lookup.inspection),
    cloudRevision: Number.isSafeInteger(lookup.cloudRevision) && lookup.cloudRevision! > 0 ? lookup.cloudRevision : undefined,
    analysisFailures: Array.isArray(lookup.analysisFailures) ? lookup.analysisFailures.filter((failure) =>
      isRecord(failure) && typeof failure.attemptId === "string" && /^[a-zA-Z0-9._:-]{1,160}$/.test(failure.attemptId)
      && typeof failure.errorCode === "string" && typeof failure.errorMessage === "string"
      && typeof failure.attemptedAt === "string" && Number.isFinite(Date.parse(failure.attemptedAt))) : undefined,
    cloudSave: normalizeCloudSave(lookup.cloudSave),
    id: lookup.id,
    createdAt: lookup.createdAt,
    frame: lookup.frame,
    ...(normalizeVisualFocusBox(lookup.focusBox) ? { focusBox: normalizeVisualFocusBox(lookup.focusBox) } : {}),
    ...(isVisualFocusMode(lookup.focusMode) ? { focusMode: lookup.focusMode } : {}),
    ...(cleanImageDataUrl(lookup.isolatedImageBase64) ? { isolatedImageBase64: cleanImageDataUrl(lookup.isolatedImageBase64) } : {}),
    ...evidence,
    result,
    errorMessage: lookup.errorMessage,
    analysisAttemptId: cleanTextValue(lookup.analysisAttemptId, 160) || undefined,
    errorCode: lookup.errorCode,
    analyzedAt: lookup.analyzedAt,
    scanQuality,
    rating,
    correction,
    notes,
    scanCategory,
    trainingLabel: typeof lookup.trainingLabel === "string" ? lookup.trainingLabel : getTrainingLabel(result, correction),
    trainingStatus,
    chatHistory: normalizeChatHistory(lookup.chatHistory),
    provenance: normalizeScanProvenance(lookup.provenance, lookup.createdAt),
    ...(normalizeCustomerVisibleReport(lookup.customerVisibleReport) ? { customerVisibleReport: normalizeCustomerVisibleReport(lookup.customerVisibleReport) } : {}),
    ...(cleanTextValue(lookup.jobId, 120) ? { jobId: cleanTextValue(lookup.jobId, 120) } : {}),
    ...(cleanTextValue(lookup.orgId, 120) ? { orgId: cleanTextValue(lookup.orgId, 120) } : {}),
    ...(isShopReviewStatus(lookup.reviewStatus) ? { reviewStatus: lookup.reviewStatus } : lookup.jobId ? { reviewStatus: getShopReviewStatus({ ...lookup, rating, correction, trainingStatus }) } : {}),
    ...(cleanTextValue(lookup.technicianUserId, 120) ? { technicianUserId: cleanTextValue(lookup.technicianUserId, 120) } : {}),
    ...(normalizeShopVehicleContext(lookup.vehicleContext) ? { vehicleContext: normalizeShopVehicleContext(lookup.vehicleContext) } : {}),
  };
}

function normalizeCloudSave(value: unknown): Lookup["cloudSave"] {
  if (!isRecord(value) || typeof value.attemptId !== "string" || !value.attemptId
    || typeof value.attemptedAt !== "string" || !Number.isFinite(Date.parse(value.attemptedAt))
    || !["unconfirmed", "acknowledged", "failed"].includes(value.status as string)
    || !["scan", "inspection", "chat"].includes(value.scope as string)) return undefined;
  return { attemptId: value.attemptId, attemptedAt: value.attemptedAt, status: value.status, scope: value.scope,
    ...(value.shopAssociation === "private" || value.shopAssociation === "cloud" ? { shopAssociation: value.shopAssociation } : {}) } as NonNullable<Lookup["cloudSave"]>;
}

function normalizeScanProvenance(value: unknown, fallbackSavedAt: string): ScanProvenance {
  const record = isRecord(value) ? value : {};
  return {
    analysisSource: isScanAnalysisSource(record.analysisSource) ? record.analysisSource : "ai_detection",
    captureMode: isScanCaptureMode(record.captureMode) ? record.captureMode : "camera",
    savedAt: typeof record.savedAt === "string" && record.savedAt.trim() ? record.savedAt : fallbackSavedAt,
  };
}

function isRating(value: unknown): value is Rating {
  return value === "up" || value === "down" || value === null;
}

function isScanCategory(value: unknown): value is ScanCategory {
  return (
    value === "engine" ||
    value === "electrical" ||
    value === "brakes" ||
    value === "steering" ||
    value === "suspension" ||
    value === "fuel" ||
    value === "airbag" ||
    value === "body" ||
    value === "leak" ||
    value === "unknown"
  );
}

function isConfidence(value: unknown): value is Confidence {
  return value === "high" || value === "medium" || value === "low";
}

function isVisualFocusMode(value: unknown): value is VisualFocusMode {
  return value === "mask" || value === "crop" || value === "full_frame";
}

function normalizeVisualFocusBox(value: unknown): VisualFocusBox | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const x = getFiniteNumber(value.x);
  const y = getFiniteNumber(value.y);
  const width = getFiniteNumber(value.width);
  const height = getFiniteNumber(value.height);
  const confidence = getFiniteNumber(value.confidence);
  if (x === null || y === null || width === null || height === null || confidence === null || width <= 0 || height <= 0) {
    return undefined;
  }

  return {
    confidence: clampNumber(confidence, 0, 1),
    height: clampNumber(height, 0.001, 1),
    width: clampNumber(width, 0.001, 1),
    x: clampNumber(x, 0, 1),
    y: clampNumber(y, 0, 1),
  };
}

function cleanImageDataUrl(value: unknown) {
  return typeof value === "string" && /^data:image\/(jpeg|png|webp);base64,/i.test(value)
    ? value
    : undefined;
}

function isScanQualityFailureReason(value: unknown): value is ScanQualityFailureReason {
  return (
    value === "too_dark" ||
    value === "lens_covered" ||
    value === "too_bright" ||
    value === "too_blurry" ||
    value === "object_too_small" ||
    value === "needs_better_photo"
  );
}

function normalizeScanQualitySnapshot(value: unknown): ScanQualitySnapshot | undefined {
  if (!isRecord(value) || typeof value.checkedAt !== "string") {
    return undefined;
  }

  return {
    accepted: value.accepted === true,
    averageLuminance: getNullableNumber(value.averageLuminance),
    brightPixelRatio: getNullableNumber(value.brightPixelRatio),
    brightnessScore: getNullableNumber(value.brightnessScore),
    cameraId: typeof value.cameraId === "string" && value.cameraId.trim() ? value.cameraId : "unknown",
    checkedAt: value.checkedAt,
    darkPixelRatio: getNullableNumber(value.darkPixelRatio),
    ...(isScanQualityFailureReason(value.failureReason) ? { failureReason: value.failureReason } : {}),
    firstPass: value.firstPass !== false,
    ...(typeof value.fixAction === "string" ? { fixAction: value.fixAction } : {}),
    glareScore: getNullableNumber(value.glareScore),
    gradientVariance: getNullableNumber(value.gradientVariance),
    motionFallback: value.motionFallback === true,
    motionScore: getNullableNumber(value.motionScore),
    motionStable: value.motionStable === true,
    objectSizeRatio: getNullableNumber(value.objectSizeRatio),
    ...(isScanQualityFailureReason(value.previousFailureReason) ? { previousFailureReason: value.previousFailureReason } : {}),
    sampleHeight: getNullableNumber(value.sampleHeight),
    sampleWidth: getNullableNumber(value.sampleWidth),
    sharpnessScore: getNullableNumber(value.sharpnessScore),
    targetCenteredScore: getNullableNumber(value.targetCenteredScore),
    targetConfidence: getNullableNumber(value.targetConfidence),
    targetLocked: value.targetLocked === true,
  };
}

function getNullableNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function getFiniteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function normalizeConfidenceScore(value: unknown, confidence: Confidence) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return clampPercent(value);
  }

  if (confidence === "high") return 84;
  if (confidence === "medium") return 72;
  return 48;
}

function normalizeConfidenceRange(value: unknown, score: unknown, confidence: Confidence) {
  if (isRecord(value) && typeof value.low === "number" && typeof value.high === "number") {
    const low = clampPercent(value.low);
    const high = clampPercent(value.high);
    return low <= high ? { low, high } : { low: high, high: low };
  }

  const normalizedScore = normalizeConfidenceScore(score, confidence);
  const spread = normalizedScore >= 80 ? 6 : normalizedScore >= 65 ? 8 : 12;
  return {
    low: clampPercent(normalizedScore - spread),
    high: clampPercent(normalizedScore + spread),
  };
}

function normalizeConfirmationNeed(value: unknown) {
  return value === "none" || value === "one_more_angle" || value === "reference_needed" ? value : undefined;
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isTrainingStatus(value: unknown): value is TrainingStatus {
  return value === "raw_unreviewed" || value === "user_confirmed" || value === "user_corrected";
}

function isShopReviewStatus(value: unknown): value is ShopReviewStatus {
  return value === "needs_review" || value === "confirmed" || value === "corrected";
}

function isScanCaptureMode(value: unknown): value is ScanCaptureMode {
  return value === "camera" || value === "upload";
}

function isScanAnalysisSource(value: unknown): value is ScanAnalysisSource {
  return value === "ai_detection" || value === "cached_match" || value === "manual_retry" || value === "offline_upgrade";
}

function isSourceType(value: unknown): value is SourceLink["sourceType"] {
  return value === "dataset" || value === "reference" || value === "search" || value === "safety";
}

function getTrainingStatus(rating: Rating | undefined, correction: string | null | undefined): TrainingStatus {
  if (correction?.trim()) {
    return "user_corrected";
  }

  if (rating === "up") {
    return "user_confirmed";
  }

  return "raw_unreviewed";
}

function getTrainingLabel(result: Partial<IdentificationResult> | undefined, correction: string | null | undefined) {
  return correction?.trim() || result?.partName || "unlabeled";
}

function categorizeScan(result?: Partial<IdentificationResult>, correction?: string): ScanCategory {
  if (correction?.trim()) {
    const correctedCategory = categorizeText(correction);
    if (correctedCategory !== "unknown") {
      return correctedCategory;
    }
  }

  if (isScanCategory(result?.scanCategory)) {
    return result.scanCategory;
  }

  const text = [correction, result?.partName, result?.whatItDoes, ...(result?.visibleObservations ?? []), ...(result?.concerns ?? [])]
    .join(" ")
    .toLowerCase();

  return categorizeText(text);
}

// Whole words only, with an optional plural: unanchored patterns matched "oil" inside "coil" and
// "gas" inside "gasket", and a correction's category overrides the model's, so "Ignition coil"
// was filed under leak. Rules run in order; the first match wins.
const CATEGORY_RULES: [ScanCategory, string[]][] = [
  ["airbag", ["airbag", "srs", "clock spring"]],
  // Named engine parts that contain a later rule's keyword ("body", "oil", "coolant", "tank").
  ["engine", ["throttle body", "oil filter", "oil pan", "valve cover", "head gasket", "cylinder head", "coolant reservoir", "coolant tank"]],
  ["brakes", ["brake", "caliper", "rotor", "pad"]],
  ["steering", ["steering", "tie rod", "rack and pinion"]],
  ["suspension", ["suspension", "control arm", "strut", "shock", "ball joint", "spring"]],
  ["fuel", ["fuel", "gas", "injector", "fuel line", "tank"]],
  // A leak is a condition, not a part: "oil" or "coolant" alone names engine fluids, not a leak.
  ["leak", ["leak", "leaking", "leakage", "drip", "dripping", "puddle", "seep", "seeping", "seepage"]],
  ["electrical", ["battery", "batteries", "alternator", "starter", "wire", "wiring", "connector", "fuse", "sensor", "electrical"]],
  ["body", ["bumper", "fender", "door", "panel", "body"]],
  ["engine", ["engine", "belt", "hose", "radiator", "thermostat", "filter", "intake", "manifold", "gasket", "oil", "coolant"]],
];
const CATEGORY_MATCHERS = CATEGORY_RULES.map(([category, words]) => [
  category,
  new RegExp(`\\b(${words.join("|")})(?:s|es)?\\b`, "i"),
] as const);

function categorizeText(text: string): ScanCategory {
  return CATEGORY_MATCHERS.find(([, pattern]) => pattern.test(text))?.[0] ?? "unknown";
}

function evidencePhotoIds(photos: Lookup["photos"], frame: Lookup["frame"]): string[] {
  return photos?.map((photo) => photo.id) ?? (isEvidenceImage(frame.imageBase64) ? ["photo-1"] : []);
}

function withValidatedConditionAssessment(result: IdentificationResult | undefined, allowedPhotoIds: readonly string[]): IdentificationResult | undefined {
  if (!result) return undefined;
  const { conditionAssessment: rawAssessment, photoReview: rawPhotoReview, ...legacyResult } = result;
  const conditionAssessment = normalizeConditionAssessment(rawAssessment, allowedPhotoIds);
  const photoReview = normalizePhotoReview(rawPhotoReview, allowedPhotoIds);
  return { ...legacyResult, ...(conditionAssessment ? { conditionAssessment } : {}), ...(photoReview ? { photoReview } : {}) };
}

function normalizeStoredIdentificationResult(value: unknown, allowedPhotoIds: readonly string[], correction?: string): IdentificationResult | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }

  const result = value as Partial<IdentificationResult>;
  if (
    typeof result.partName !== "string" ||
    !isConfidence(result.confidence) ||
    typeof result.whatItDoes !== "string" ||
    !Array.isArray(result.visibleObservations) ||
    !Array.isArray(result.concerns) ||
    !Array.isArray(result.evidence) ||
    typeof result.nextAction !== "string" ||
    typeof result.needsBetterPhoto !== "boolean" ||
    typeof result.isSafetyCritical !== "boolean" ||
    (result.safetyTriage !== "can_help" && result.safetyTriage !== "needs_better_photo" && result.safetyTriage !== "needs_professional")
  ) {
    return undefined;
  }

  const conditionAssessment = normalizeConditionAssessment(result.conditionAssessment, allowedPhotoIds);
  const photoReview = normalizePhotoReview(result.photoReview, allowedPhotoIds);
  return withSafeGuidance({
    partName: cleanText(result.partName, 80),
    confidence: result.confidence,
    confidenceScore: normalizeConfidenceScore(result.confidenceScore, result.confidence),
    confidenceRange: normalizeConfidenceRange(result.confidenceRange, result.confidenceScore, result.confidence),
    confirmationNeed: normalizeConfirmationNeed(result.confirmationNeed),
    scanCategory: isScanCategory(result.scanCategory) ? result.scanCategory : categorizeScan(result, correction),
    candidateMatches: normalizeCandidateMatches(result.candidateMatches),
    primaryPart: normalizeCandidatePart(result.primaryPart, result.partName, result.confidence, result.scanCategory),
    candidateParts: normalizeCandidateParts(result.candidateParts),
    possibleVehicleContexts: normalizePossibleVehicleContexts(result.possibleVehicleContexts),
    measurements: normalizePartMeasurements(result.measurements),
    requiredNextEvidence: cleanStringArray(result.requiredNextEvidence ?? [], 6, 220),
    ...(isFitmentConfidence(result.fitmentConfidence) ? { fitmentConfidence: result.fitmentConfidence } : {}),
    whatItDoes: cleanText(result.whatItDoes, 500),
    visibleObservations: cleanStringArray(result.visibleObservations, 6, 180),
    evidenceRegions: normalizeEvidenceRegions(result.evidenceRegions, result.visibleObservations, result.evidence),
    ...(conditionAssessment ? { conditionAssessment } : {}),
    ...(photoReview ? { photoReview } : {}),
    sceneObjects: normalizeSceneObjects(result.sceneObjects),
    concerns: cleanStringArray(result.concerns, 6, 180),
    safetyTriage: result.safetyTriage,
    isSafetyCritical: result.isSafetyCritical,
    nextAction: cleanText(result.nextAction, 500),
    needsBetterPhoto: result.needsBetterPhoto,
    evidence: cleanStringArray(result.evidence, 8, 320),
    sourceLinks: normalizeSourceLinks(result.sourceLinks),
    ...(normalizeIdentifyModelRun(result.modelRun) ? { modelRun: normalizeIdentifyModelRun(result.modelRun) } : {}),
  });
}

function normalizeIdentifyModelRun(value: unknown): IdentifyModelRun | undefined {
  if (!isRecord(value) || !isIdentifyProvider(value.provider) || typeof value.model !== "string") {
    return undefined;
  }

  const latencyMs = typeof value.latencyMs === "number" && Number.isFinite(value.latencyMs) && value.latencyMs >= 0
    ? Math.round(value.latencyMs)
    : 0;
  const model = cleanText(value.model, 160);
  if (!model) {
    return undefined;
  }

  return {
    provider: value.provider,
    model,
    latencyMs,
    ...normalizeRunProvenance(value),
    ...selectionInputFields(value),
    ...(typeof value.fallbackReason === "string" && value.fallbackReason.trim()
      ? { fallbackReason: cleanText(value.fallbackReason, 120) }
      : {}),
    ocrUsed: value.ocrUsed === true,
  };
}

function normalizeRunProvenance(value: Record<string, unknown>) {
  return Object.fromEntries(["runId", "promptVersion", "pipelineVersion"].flatMap((key) =>
    typeof value[key] === "string" && /^[a-zA-Z0-9._:-]{1,160}$/.test(value[key]) ? [[key, value[key]]] : []));
}

function isIdentifyProvider(value: unknown): value is IdentifyProvider {
  return value === "gemini" || value === "huggingface" || value === "groq" || value === "ollama" || value === "on-device";
}

function normalizeCandidateMatches(value: unknown): CandidateMatch[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is Partial<CandidateMatch> => typeof item === "object" && item !== null)
    .map((candidate) => ({
      partName: typeof candidate.partName === "string" ? cleanText(candidate.partName, 80) : "",
      confidence: isConfidence(candidate.confidence) ? candidate.confidence : "low",
      scanCategory: isScanCategory(candidate.scanCategory) ? candidate.scanCategory : categorizeText(candidate.partName ?? ""),
      reason: typeof candidate.reason === "string" ? cleanText(candidate.reason, 180) : "",
    }))
    .filter((candidate) => candidate.partName && candidate.reason)
    .slice(0, 4);
}

function normalizeCandidatePart(
  value: unknown,
  fallbackPartName?: string,
  fallbackConfidence?: Confidence,
  fallbackCategory?: ScanCategory,
): CandidatePart | undefined {
  if (!isRecord(value)) {
    return fallbackPartName && fallbackConfidence && fallbackCategory
      ? {
          partName: cleanText(fallbackPartName, 80),
          confidence: fallbackConfidence,
          scanCategory: fallbackCategory,
          evidence: [],
        }
      : undefined;
  }

  const partName = typeof value.partName === "string" ? cleanText(value.partName, 80) : "";
  if (!partName) {
    return undefined;
  }

  return {
    partName,
    confidence: isConfidence(value.confidence) ? value.confidence : "low",
    scanCategory: isScanCategory(value.scanCategory) ? value.scanCategory : categorizeText(partName),
    evidence: Array.isArray(value.evidence) ? cleanStringArray(value.evidence, 4, 180) : [],
    ...(typeof value.whyNotPrimary === "string" && value.whyNotPrimary.trim()
      ? { whyNotPrimary: cleanText(value.whyNotPrimary, 180) }
      : {}),
  };
}

function normalizeCandidateParts(value: unknown): CandidatePart[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((candidate) => normalizeCandidatePart(candidate))
    .filter((candidate): candidate is CandidatePart => Boolean(candidate))
    .slice(0, 4);
}

function normalizePossibleVehicleContexts(value: unknown): PossibleVehicleContext[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is Partial<PossibleVehicleContext> => isRecord(item))
    .map((item) => ({
      label: typeof item.label === "string" ? cleanText(item.label, 100) : "",
      confidence: isConfidence(item.confidence) ? item.confidence : "low",
      evidence: Array.isArray(item.evidence) ? cleanStringArray(item.evidence, 4, 180) : [],
    }))
    .filter((item) => item.label)
    .slice(0, 3);
}

function normalizePartMeasurements(value: unknown): PartMeasurement[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is Partial<PartMeasurement> => isRecord(item))
    .map((item) => ({
      label: typeof item.label === "string" ? cleanText(item.label, 80) : "",
      valueMm: typeof item.valueMm === "number" && Number.isFinite(item.valueMm) ? Math.max(0, item.valueMm) : 0,
      confidence: isConfidence(item.confidence) ? item.confidence : "low",
      method: item.method === "reference_object" || item.method === "visible_marking" || item.method === "estimated" ? item.method : "estimated",
      caveat: typeof item.caveat === "string" ? cleanText(item.caveat, 180) : "Estimated; verify before ordering parts.",
    }))
    .filter((item) => item.label && item.valueMm > 0)
    .slice(0, 4);
}

function isFitmentConfidence(value: unknown): value is FitmentConfidence {
  return value === "not_applicable" || value === "needs_vehicle_context" || value === "needs_catalog_verification" || value === "possible" || value === "supported";
}

function normalizeEvidenceRegions(regions: unknown, observations: unknown[], evidence: unknown[]): EvidenceRegion[] {
  if (Array.isArray(regions)) {
    const cleaned = regions
      .filter((item): item is Partial<EvidenceRegion> => typeof item === "object" && item !== null)
      .map((region) => ({
        label: typeof region.label === "string" ? cleanText(region.label, 80) : "",
        observation: typeof region.observation === "string" ? cleanText(region.observation, 180) : "",
        regionLabel: typeof region.regionLabel === "string" ? cleanText(region.regionLabel, 80) : "Scanned area",
      }))
      .filter((region) => region.label && region.observation)
      .slice(0, 4);

    if (cleaned.length) {
      return cleaned;
    }
  }

  return cleanStringArray([...observations, ...evidence], 3, 180).map((observation, index) => ({
    label: index === 0 ? "Primary clue" : `Clue ${index + 1}`,
    observation,
    regionLabel: "Scanned area",
  }));
}

function normalizeSceneObjects(value: unknown): SceneObject[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is Partial<SceneObject> => typeof item === "object" && item !== null)
    .map((entry) => ({
      name: typeof entry.name === "string" ? cleanText(entry.name, 80) : "",
      category: typeof entry.category === "string" && entry.category.trim()
        ? (isScanCategory(entry.category) ? entry.category : cleanText(entry.category, 40))
        : "unknown",
      regionLabel: typeof entry.regionLabel === "string" ? cleanText(entry.regionLabel, 40) : "Scanned area",
      primary: entry.primary === true,
      rectangle: normalizePartRectangle(entry.rectangle),
    }))
    .filter((entry) => entry.name)
    .slice(0, MAX_SCENE_COMPONENTS);
}

function normalizeSourceLinks(value: unknown): SourceLink[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is Partial<SourceLink> => typeof item === "object" && item !== null)
    .map((link) => ({
      label: typeof link.label === "string" ? cleanText(link.label, 80) : "",
      url: typeof link.url === "string" && link.url.length <= 2048 ? link.url.trim() : "",
      sourceType: isSourceType(link.sourceType) ? link.sourceType : "reference",
    }))
    .filter((link) => link.label && /^https:\/\//.test(link.url))
    .slice(0, 6);
}

function normalizeChatHistory(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map(normalizeChatMessage).filter((message): message is ChatMessage => Boolean(message)).slice(-MAX_CHAT_MESSAGES);
}

function normalizeChatMessage(value: unknown): ChatMessage | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const message = value as Partial<ChatMessage>;
  if (!isChatRole(message.role) || typeof message.content !== "string" || typeof message.timestamp !== "string") {
    return null;
  }

  return {
    id: typeof message.id === "string" ? message.id : createId(),
    role: message.role,
    content: cleanChatContent(message.role, message.content),
    ...(message.role === "assistant" && Array.isArray(message.sources) ? { sources: normalizeSourceLinks(message.sources) } : {}),
    timestamp: message.timestamp,
  };
}

function isChatRole(value: unknown): value is ChatMessage["role"] {
  return value === "user" || value === "assistant";
}

function cleanText(value: string, maxLength: number) {
  return value.trim().replace(/\s+/g, " ").slice(0, maxLength);
}

function cleanTextValue(value: unknown, maxLength: number) {
  return typeof value === "string" ? cleanText(value, maxLength) : "";
}

function normalizeShopVehicleContext(value: unknown): ShopVehicleContext | undefined {
  return normalizeVehicleContext(value);
}

function normalizeCustomerVisibleReport(value: unknown): CustomerVisibleReport | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const title = cleanTextValue(value.title, 140);
  const summary = cleanTextValue(value.summary, 600);
  const generatedAt = cleanTextValue(value.generatedAt, 80);
  if (!title || !summary || !generatedAt) {
    return undefined;
  }

  return { generatedAt, summary, title };
}

function getShopReviewStatus(lookup: Pick<Lookup, "correction" | "jobId" | "rating" | "reviewStatus" | "trainingStatus">): ShopReviewStatus | undefined {
  if (!lookup.jobId && !lookup.reviewStatus) {
    return undefined;
  }

  if (lookup.correction?.trim() || lookup.trainingStatus === "user_corrected") {
    return "corrected";
  }

  if (lookup.rating === "up" || lookup.trainingStatus === "user_confirmed") {
    return "confirmed";
  }

  return "needs_review";
}

function cleanStringArray(value: unknown[], maxItems: number, maxItemLength: number) {
  return value.filter((item): item is string => typeof item === "string").map((item) => cleanText(item, maxItemLength)).filter(Boolean).slice(0, maxItems);
}

function hasLocalStorage() {
  return typeof localStorage !== "undefined";
}

function createId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `lookup-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function isQuotaError(error: unknown) {
  return error instanceof DOMException && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");
}
