import { beforeEach, describe, expect, it } from "vitest";
import { accountStorageKey, setActiveAccount } from "../lib/accountScope";
import { createLookup, getLookup, LOOKUPS_STORAGE_KEY, normalizeLookup, readLookups, saveExistingLookup, scanStateFromLookup, updateLookup, updateLookupResult, updateLookupVisualSelection, withRetriedLookupResult } from "./storage";
import type { ConditionAssessment, IdentificationResult, PartInspection, PhotoReview, ScanAnalysisState } from "../types";
const image = "data:image/jpeg;base64,YQ==";
const box = { x: 0.1, y: 0.1, width: 0.3, height: 0.4, confidence: 0.8 };
const state: ScanAnalysisState = {
  frame: { imageBase64: image, capturedAt: "2026-11-05T00:00:00Z" },
  photos: ["overview", "close_up", "marking"].map((label, index) => ({ id: `p${index}`, label: label as "overview", imageBase64: image, capturedAt: "2026-11-05T00:00:00Z" })),
  focusBox: box, focusMode: "mask", isolatedImageBase64: image,
  isolatedObjects: [
    { name: "Secondary", category: "electrical", primary: false, focusBox: box, isolatedImageBase64: image },
    { name: "Primary", category: "engine", primary: true, focusBox: box, isolatedImageBase64: image },
  ],
};
const conditionAssessment = (photoId: string): ConditionAssessment => ({
  version: 1, observations: [{ id: "edge", text: "Flaking is visible.", photoIds: [photoId] }],
  possibleCauses: [{ text: "Moisture exposure is possible.", observationIds: ["edge"] }],
  unknowns: ["Depth is unknown."],
  nextEvidence: { kind: "photo", request: "Photograph the rear surface.", purpose: "Show the currently hidden area.", photoIds: [photoId] },
});
const identification: IdentificationResult = {
  partName: "Rocker panel", confidence: "low", scanCategory: "body", candidateMatches: [],
  whatItDoes: "Body structure", visibleObservations: ["Orange flaking"], evidenceRegions: [], concerns: [],
  safetyTriage: "can_help", isSafetyCritical: false, nextAction: "Have the area inspected.", needsBetterPhoto: true,
  evidence: ["Visible edge"], sourceLinks: [],
};
const photoReview: PhotoReview = { version: 1, photos: [
  { photoId: "p0", status: "observations_returned", summary: "The edge appears smooth." },
  { photoId: "p1", status: "limited_view", summary: "A dark line may be a shadow; the reverse is hidden." },
], disagreements: [{ id: "edge", photoIds: ["p0", "p1"], description: "The edge looks different between these views.",
  nextEvidence: { request: "Show the edge under even light.", purpose: "Distinguish shadow from a surface break." } }] };
const inspection: PartInspection = {
  confirmedPartName: "Rocker panel", partNumber: "", identityEvidence: "Checked vehicle location",
  visibleCondition: "uncertain", visibleNotes: "Rear surface not inspected", functionalStatus: "not_tested", functionalNotes: "",
  inspectorName: "Sam", inspectedAt: "2026-11-05T01:00:00.000Z",
};
describe("durable visual evidence", () => {
  beforeEach(() => { localStorage.clear(); setActiveAccount("owner"); });
  const selectedPart = { photoId: "p0", rectangle: { x: box.x, y: box.y, width: box.width, height: box.height }, cropPhotoId: "p1" };
  it("retains the selected source, rectangle and linked crop through save/reopen/retry", () => {
    const saved = createLookup({ ...state, selectedPart, result: identification }).value;
    expect(scanStateFromLookup(getLookup(saved.id)!)).toMatchObject({ selectedPart });
    const retried = withRetriedLookupResult(saved, { frame: state.frame, result: { ...identification, partName: "Alternator" } });
    expect(retried).toMatchObject({ selectedPart, photos: state.photos, result: { partName: "Alternator" } });
    expect(saveExistingLookup(retried).ok).toBe(true);
    expect(getLookup(saved.id)).toMatchObject({ selectedPart });
  });
  it("retains a legacy single-photo target without inventing an attached crop", () => {
    const legacyTarget = { photoId: "photo-1", rectangle: selectedPart.rectangle };
    const saved = createLookup({ frame: state.frame, selectedPart: legacyTarget });
    expect(saved.ok).toBe(true);
    const reopened = scanStateFromLookup(getLookup(saved.value.id)!);
    expect(reopened.selectedPart).toEqual(legacyTarget);
    expect(reopened.photos).toBeUndefined();
    expect(createLookup({ frame: { ...state.frame, imageBase64: "/brand/deepspec-symbol.webp" }, selectedPart: legacyTarget }).ok).toBe(false);
  });
  it.each([
    { ...selectedPart, photoId: "missing" },
    { ...selectedPart, photoId: "p1" },
    { ...selectedPart, cropPhotoId: "missing" },
    { ...selectedPart, rectangle: { ...selectedPart.rectangle, x: 0.9 } },
    null,
  ])("rejects a damaged selected-part reference without discarding saved evidence: %j", (invalid) => {
    const saved = createLookup({ ...state, selectedPart }).value;
    const raw = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    const damaged = { ...state, selectedPart: invalid } as unknown as ScanAnalysisState;
    expect(createLookup(damaged).ok).toBe(false);
    expect(saveExistingLookup({ ...saved, selectedPart: invalid } as unknown as typeof saved).ok).toBe(false);
    expect(withRetriedLookupResult(saved, { ...damaged, result: identification })).toBe(saved);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(raw);
    const unreadable = JSON.stringify([{ ...saved, selectedPart: invalid }]);
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), unreadable);
    expect(readLookups().ok).toBe(false);
    expect(createLookup(state).ok).toBe(false);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(unreadable);
  });
  it("rejects a retry that orphans the saved target and preserves the original result", () => {
    const saved = createLookup({ ...state, selectedPart, result: identification }).value;
    const raw = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    const retry = { frame: state.frame, photos: [{ ...state.photos![0], id: "replacement" }], result: { ...identification, partName: "Different" } };
    expect(withRetriedLookupResult(saved, retry)).toBe(saved);
    expect(saveExistingLookup(saved, retry).ok).toBe(false);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(raw);
  });
  it("keeps the linked detail when the main rectangle is applied without moving it", () => {
    const saved = createLookup({ ...state, selectedPart, result: identification }).value;
    expect(updateLookupVisualSelection(saved.id, box, null, saved).ok).toBe(true);
    expect(getLookup(saved.id)?.selectedPart).toEqual(selectedPart);
  });
  it("corrects the main target rectangle, detaches its old crop, and leaves the saved answer intact", () => {
    const saved = createLookup({ ...state, selectedPart, result: identification }).value;
    const originalResult = getLookup(saved.id)!.result;
    const nextBox = { ...box, x: 0.4 };
    expect(updateLookupVisualSelection(saved.id, nextBox, 0, saved).ok).toBe(true);
    expect(scanStateFromLookup(getLookup(saved.id)!)).toMatchObject({ selectedPart: { photoId: "p0", rectangle: { x: 0.4, y: box.y, width: box.width, height: box.height } }, result: originalResult, photos: state.photos });
    expect(getLookup(saved.id)?.selectedPart).not.toHaveProperty("cropPhotoId");
    const corrected = getLookup(saved.id)!;
    expect(corrected.selectedPart?.previousCropPhotoId).toBe("p1");
    expect(Date.parse(corrected.selectedPart!.correctedAt!)).toBeGreaterThan(0);
    expect(updateLookupVisualSelection(saved.id, { ...box, x: 0.25 }, null, corrected).ok).toBe(true);
    expect(getLookup(saved.id)?.selectedPart?.previousCropPhotoId).toBe("p1");
    expect(getLookup(saved.id)?.photos).toEqual(state.photos);
  });
  it("records the edit even if the original scan had no crop", () => {
    const selected = { photoId: "p0", rectangle: selectedPart.rectangle };
    const saved = createLookup({ ...state, selectedPart: selected, result: identification }).value;
    expect(updateLookupVisualSelection(saved.id, { ...box, x: 0.4 }, null, saved).ok).toBe(true);
    const current = getLookup(saved.id)!;
    expect(current.photos).toEqual(state.photos);
    expect(current.selectedPart?.correctedAt).toEqual(expect.any(String));
    expect(current.selectedPart?.previousCropPhotoId).toBeUndefined();
  });
  it("preserves the main selected part when correcting a secondary object and detects a stale target", () => {
    const saved = createLookup({ ...state, selectedPart, result: identification }).value;
    expect(updateLookupVisualSelection(saved.id, { ...box, x: 0.4 }, 1, saved).ok).toBe(true);
    expect(getLookup(saved.id)?.selectedPart).toEqual(selectedPart);
    const current = getLookup(saved.id)!;
    const changed = { ...current, selectedPart: { ...selectedPart, rectangle: { ...selectedPart.rectangle, x: 0.3 } } };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([changed]));
    expect(updateLookupVisualSelection(saved.id, box, null, current)).toMatchObject({ ok: false, message: expect.stringContaining("changed while you were editing") });
    expect(getLookup(saved.id)).toMatchObject(changed);
  });
  it("does not reuse a reserved scan ID for a different selected part", () => {
    const saved = createLookup({ ...state, selectedPart }, "selected-reserved").value;
    expect(createLookup({ ...state, selectedPart: { ...selectedPart, rectangle: { ...selectedPart.rectangle, x: 0.4 } } }, saved.id).ok).toBe(false);
    expect(getLookup(saved.id)).toEqual(saved);
  });
  it("does not overwrite a newer target correction with a stale retry snapshot", () => {
    const saved = createLookup({ ...state, selectedPart, result: identification }).value;
    expect(updateLookupVisualSelection(saved.id, { ...box, x: 0.4 }, null, saved).ok).toBe(true);
    const raw = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    const staleRetry = { ...state, selectedPart, result: { ...identification, partName: "Stale retry answer" } };
    expect(saveExistingLookup(saved, staleRetry)).toMatchObject({ ok: false, message: expect.stringContaining("selected part changed") });
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(raw);
  });
  it.each([true, false])("rejects an in-flight result after another tab changes its target (original target: %s)", (hasTarget) => {
    const saved = createLookup({ ...state, ...(hasTarget ? { selectedPart } : {}), result: identification }).value;
    expect(updateLookupVisualSelection(saved.id, { ...box, x: 0.4 }, null, saved).ok).toBe(true);
    const raw = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    const result = updateLookupResult(saved.id, { ...identification, partName: "Stale answer" }, undefined,
      { ...state.frame, imageBase64: "data:image/jpeg;base64,Yg==" }, saved);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("selected part changed") });
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(raw);
  });
  it("accepts a completed result for the same target and keeps optional legacy updates compatible", () => {
    const saved = createLookup({ ...state, selectedPart, result: identification }).value;
    const expected = { selectedPart: { ...selectedPart, rectangle: { height: box.height, width: box.width, y: box.y, x: box.x } } };
    expect(updateLookupResult(saved.id, { ...identification, partName: "Fresh answer" }, undefined, undefined, expected).ok).toBe(true);
    expect(getLookup(saved.id)).toMatchObject({ selectedPart, result: { partName: "Fresh answer" } });
    const legacy = createLookup({ frame: state.frame }).value;
    expect(updateLookupResult(legacy.id, identification, undefined, undefined, {}).ok).toBe(true);
    expect(updateLookupResult(legacy.id, { ...identification, partName: "Legacy answer" }).ok).toBe(true);
    expect(getLookup(legacy.id)?.result?.partName).toBe("Legacy answer");
  });
  it("preserves per-photo AI areas across save/reopen and replaces them on retry without editing human evidence", () => {
    const assessment = conditionAssessment("p1");
    assessment.version = 2;
    assessment.observations[0].areas = [{ photoId: "p1", rectangle: { x: 0.2, y: 0.3, width: 0.1, height: 0.4 } }];
    const saved = createLookup({ ...state, result: { ...identification, conditionAssessment: assessment } }).value;
    updateLookup(saved.id, { notes: "Human note" });
    expect(saveExistingLookup({ ...getLookup(saved.id)!, inspection }).ok).toBe(true);
    const reopened = getLookup(saved.id)!;
    expect(scanStateFromLookup(reopened).result?.conditionAssessment).toEqual(assessment);
    const next = structuredClone(assessment);
    next.observations[0].photoIds = ["p2"];
    next.observations[0].areas = [{ photoId: "p2", rectangle: { x: 0.5, y: 0.2, width: 0.2, height: 0.3 } }];
    const retried = withRetriedLookupResult(reopened, { ...state, result: { ...identification, conditionAssessment: next } });
    expect(retried.result?.conditionAssessment).toEqual(next);
    expect(retried.inspection).toEqual(inspection);
    expect(retried.notes).toBe("Human note");
    expect(retried.photos).toEqual(reopened.photos);
    expect(reopened.result?.conditionAssessment).toEqual(assessment);
    next.observations[0].areas[0].photoId = "p0";
    expect(updateLookupResult(saved.id, { ...identification, conditionAssessment: next }).value?.result).not.toHaveProperty("conditionAssessment");
  });
  it("retains partial photo review and disagreement across save/reopen without marking the omitted photo reviewed", () => {
    const saved = createLookup({ ...state, result: { ...identification, photoReview } }).value;
    updateLookup(saved.id, { notes: "Human note", correction: "User label" });
    const reopened = scanStateFromLookup(getLookup(saved.id)!);
    expect(reopened.result?.photoReview).toEqual(photoReview);
    expect(reopened.result?.photoReview?.photos.map((photo) => photo.photoId)).toEqual(["p0", "p1"]);
    expect(reopened.photos).toEqual(state.photos);
    expect(getLookup(saved.id)?.notes).toBe("Human note");
  });
  it("replaces review coverage on retry and does not inherit it when the next result omits it", () => {
    const saved = createLookup({ ...state, result: { ...identification, photoReview } }).value;
    const laterReview: PhotoReview = { version: 1, photos: [{ photoId: "p2", status: "not_assessed", summary: "The marking is unreadable." }], disagreements: [] };
    expect(saveExistingLookup(saved, { ...state, result: { ...identification, photoReview: laterReview } }).ok).toBe(true);
    expect(getLookup(saved.id)?.result?.photoReview).toEqual(laterReview);
    expect(saveExistingLookup(getLookup(saved.id)!, { ...state, result: identification }).ok).toBe(true);
    expect(getLookup(saved.id)?.result).not.toHaveProperty("photoReview");
    expect(updateLookupResult(saved.id, { ...identification, photoReview }).ok).toBe(true);
    expect(getLookup(saved.id)?.result?.photoReview).toEqual(photoReview);
  });
  it.each(["wrong-photo", "duplicate", "unassessed-disagreement"])("omits an invalid %s review while preserving original photos, AI answer and human work", (kind) => {
    const invalid = structuredClone(photoReview);
    if (kind === "wrong-photo") invalid.photos[0].photoId = "photo-1";
    if (kind === "duplicate") invalid.photos[1].photoId = "p0";
    if (kind === "unassessed-disagreement") invalid.photos[1].status = "not_assessed";
    const result = { ...identification, photoReview: invalid };
    const saved = createLookup({ ...state, result }).value;
    expect(saved.result).not.toHaveProperty("photoReview");
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([{ ...saved, result, inspection }]));
    const reopened = getLookup(saved.id)!;
    expect(reopened.result).not.toHaveProperty("photoReview");
    expect(reopened.result?.partName).toBe(identification.partName);
    expect(reopened.photos).toEqual(state.photos);
    expect(reopened.inspection).toEqual(inspection);
  });
  it("validates review against replacement retry photos and leaves legacy absence unreported", () => {
    const saved = createLookup({ ...state, result: identification }).value;
    expect(getLookup(saved.id)?.result).not.toHaveProperty("photoReview");
    const retried = withRetriedLookupResult(saved, { ...state, photos: [{ ...state.photos![0], id: "new-original" }], result: { ...identification, photoReview } });
    expect(retried.result).not.toHaveProperty("photoReview");
    const legacy = createLookup({ frame: state.frame, result: { ...identification, photoReview: { version: 1,
      photos: [{ photoId: "photo-1", status: "limited_view", summary: "Only one side is visible." }], disagreements: [] } } }).value;
    expect(getLookup(legacy.id)?.result?.photoReview?.photos[0].photoId).toBe("photo-1");
    expect(normalizeLookup({ ...legacy, frame: { ...legacy.frame, imageBase64: "placeholder" } })?.result).not.toHaveProperty("photoReview");
  });
  it.each(["same_part_or_area", "independent", "unknown"] as const)("retains %s through save, reopen, retry and result updates", (photoRelationship) => {
    const saved = createLookup({ ...state, photoRelationship }).value;
    expect(scanStateFromLookup(getLookup(saved.id)!).photoRelationship).toBe(photoRelationship);
    const retried = withRetriedLookupResult(saved, { frame: state.frame, photoRelationship, result: identification });
    expect(retried.photoRelationship).toBe(photoRelationship);
    expect(saveExistingLookup(saved, { frame: state.frame, photoRelationship, result: identification }).ok).toBe(true);
    expect(updateLookupResult(saved.id, identification).ok).toBe(true);
    expect(getLookup(saved.id)).toMatchObject({ photoRelationship, photos: state.photos });
  });
  it.each(["same_part_or_area", "independent"] as const)("does not attribute an unknown retry to saved %s evidence", (photoRelationship) => {
    const saved = createLookup({ ...state, photoRelationship, result: identification }).value;
    const unknownRetry = { frame: state.frame, result: { ...identification, partName: "Unknown-relationship analysis" } };
    const raw = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    expect(withRetriedLookupResult(saved, unknownRetry)).toBe(saved);
    expect(saveExistingLookup(saved, unknownRetry)).toMatchObject({ ok: false, message: expect.stringContaining("photo relationship changed") });
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(raw);
    // A screen snapshot with no new analysis is an ordinary save, not a retry.
    expect(saveExistingLookup(saved, { frame: state.frame }).ok).toBe(true);
    expect(getLookup(saved.id)).toMatchObject({ photoRelationship, result: { partName: identification.partName }, photos: state.photos });
  });
  it.each(["unknown", undefined] as const)("allows a legacy unknown retry only for unknown saved evidence: %s", (photoRelationship) => {
    const saved = createLookup({ ...state, photoRelationship }).value;
    expect(saveExistingLookup(saved, { frame: state.frame, result: identification }).ok).toBe(true);
    expect(getLookup(saved.id)).toMatchObject({ result: { partName: identification.partName }, photos: state.photos });
    expect(getLookup(saved.id)?.photoRelationship).toBe(photoRelationship);
  });
  it("rejects a retry from a different relationship and retains the stored exact legacy representation", () => {
    const saved = createLookup({ ...state, photoRelationship: "independent", result: identification }).value;
    const retry = { ...state, photoRelationship: "same_part_or_area" as const, result: { ...identification, partName: "Changed" } };
    const raw = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    expect(withRetriedLookupResult(saved, retry)).toBe(saved);
    expect(saveExistingLookup(saved, retry)).toMatchObject({ ok: false, message: expect.stringContaining("photo relationship changed") });
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(raw);
    const legacy = createLookup(state).value;
    expect(saveExistingLookup(legacy, { ...state, photoRelationship: "unknown", result: identification }).ok).toBe(true);
    expect(getLookup(legacy.id)?.photoRelationship).toBeUndefined();
  });
  it("does not reuse a reserved scan ID for a changed photo relationship", () => {
    const saved = createLookup({ ...state, photoRelationship: "same_part_or_area" }, "reserved").value;
    expect(createLookup({ ...state, photoRelationship: "independent" }, "reserved").ok).toBe(false);
    expect(getLookup("reserved")).toEqual(saved);
    const legacy = createLookup(state, "legacy").value;
    expect(createLookup({ ...state, photoRelationship: "unknown" }, "legacy")).toEqual({ ok: true, value: legacy });
  });
  it("rejects invalid relationships at creation, retry and restore without losing originals", () => {
    const saved = createLookup({ ...state, photoRelationship: "independent", result: identification }).value;
    const raw = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    const invalid = { ...state, photoRelationship: "same_car", result: { ...identification, partName: "Changed" } } as unknown as ScanAnalysisState;
    const failed = createLookup(invalid);
    expect(failed.ok).toBe(false); expect(failed.value.photos).toEqual(state.photos);
    expect(withRetriedLookupResult(saved, invalid)).toBe(saved);
    expect(saveExistingLookup(saved, invalid).ok).toBe(false);
    expect(saveExistingLookup({ ...saved, photoRelationship: invalid.photoRelationship }).ok).toBe(false);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(raw);
    const damaged = JSON.stringify([{ ...saved, photoRelationship: "same_car" }]);
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), damaged);
    expect(readLookups().ok).toBe(false);
    expect(createLookup(state).ok).toBe(false);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(damaged);
  });
  it("retains all photos and secondary cutouts through save, normalization and reopen", () => {
    const saved = createLookup(state);
    expect(saved.ok).toBe(true);
    const reopened = scanStateFromLookup(getLookup(saved.value.id)!);
    expect(reopened.photos).toEqual(state.photos);
    expect(reopened.isolatedObjects).toEqual(state.isolatedObjects);
    expect(reopened.frame).toEqual(state.frame);
    const retried = withRetriedLookupResult(saved.value, { frame: state.frame, result: { partName: "Updated" } as NonNullable<ScanAnalysisState["result"]> });
    expect(retried.photos).toEqual(state.photos);
    expect(retried.isolatedObjects).toEqual(state.isolatedObjects);
  });
  it("corrects the displayed secondary index without changing original pixels or primary cutout", () => {
    const saved = createLookup(state).value;
    const nextBox = { ...box, x: 0.5 };
    expect(updateLookupVisualSelection(saved.id, nextBox, 1, saved).ok).toBe(true);
    const reopened = getLookup(saved.id)!;
    expect(reopened.isolatedObjects?.[0]).toMatchObject({ name: "Secondary", focusBox: nextBox, focusMode: "crop", isolatedImageBase64: "", correctedAt: expect.any(String) });
    expect(reopened.isolatedObjects?.[1]).toEqual(state.isolatedObjects?.[1]);
    expect(reopened.isolatedImageBase64).toBe(image);
    expect(reopened.frame).toEqual(state.frame);
    expect(reopened.result).toEqual(saved.result);
  });
  it("primary correction clears both stale cutouts and survives reopen", () => {
    const saved = createLookup(state).value;
    expect(updateLookupVisualSelection(saved.id, box, 0, saved).ok).toBe(true);
    const reopened = getLookup(saved.id)!;
    expect(reopened.isolatedImageBase64).toBe("");
    expect(reopened.focusMode).toBe("crop");
    expect(reopened.isolatedObjects?.[1]).toMatchObject({ focusMode: "crop", isolatedImageBase64: "" });
    expect(updateLookupVisualSelection(saved.id, box, 9, reopened)).toMatchObject({ ok: false });
    setActiveAccount("other");
    expect(updateLookupVisualSelection(saved.id, box, null, reopened)).toMatchObject({ ok: false, value: null });
  });
  it.each(["object order", "object replacement", "original", "photo group", "relationship", "selection", "analysis"])("rejects a correction after the saved %s changes", (change) => {
    const saved = createLookup({ ...state, isolatedObjects: [...state.isolatedObjects!, {
      name: "Third", category: "body", primary: false, focusBox: { ...box, x: 0.6 }, isolatedImageBase64: image,
    }] }).value;
    const newer = structuredClone(saved);
    if (change === "object order") newer.isolatedObjects = [newer.isolatedObjects![2], newer.isolatedObjects![1], newer.isolatedObjects![0]];
    if (change === "object replacement") newer.isolatedObjects![0].name = "Different component";
    if (change === "original") newer.frame.imageBase64 = "data:image/jpeg;base64,Yg==";
    if (change === "photo group") newer.photos![1].id = "replacement-angle";
    if (change === "relationship") newer.photoRelationship = "independent";
    if (change === "selection") newer.isolatedObjects![0].focusBox.x = 0.4;
    if (change === "analysis") newer.analysisAttemptId = "replacement-analysis";
    const latestRaw = JSON.stringify([newer]);
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), latestRaw);
    expect(updateLookupVisualSelection(saved.id, { ...box, x: 0.5 }, 1, saved)).toMatchObject({ ok: false, message: expect.stringContaining("changed while you were editing") });
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(latestRaw);
  });
  it("preserves unrelated newer notes and accepts equivalent box property order", () => {
    const saved = createLookup(state).value;
    updateLookup(saved.id, { notes: "Mechanic note entered while the area editor was open" });
    const displayed = { ...saved, focusBox: { confidence: box.confidence, height: box.height, width: box.width, y: box.y, x: box.x } };
    expect(updateLookupVisualSelection(saved.id, { ...box, x: 0.4 }, 1, displayed).ok).toBe(true);
    expect(getLookup(saved.id)?.notes).toBe("Mechanic note entered while the area editor was open");
  });
  it("refuses a malformed extra photo instead of silently discarding it on the next write", () => {
    const saved = createLookup(state).value;
    const raw = JSON.stringify([{ ...saved, photos: [...state.photos!, { id: "broken" }] }]);
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), raw);
    expect(readLookups().ok).toBe(false);
    expect(createLookup(state).ok).toBe(false);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(raw);
  });

  it("retains linked condition evidence through save, reopen and retry without replacing human inspection", () => {
    const assessment = conditionAssessment("p1");
    const saved = createLookup({ ...state, result: { ...identification, conditionAssessment: assessment } });
    expect(saved.ok).toBe(true);
    expect(scanStateFromLookup(getLookup(saved.value.id)!).result?.conditionAssessment).toEqual(assessment);
    const humanReviewed = { ...saved.value, inspection, rating: "up" as const, reviewStatus: "confirmed" as const };
    const retried = withRetriedLookupResult(humanReviewed, { frame: state.frame, result: { ...identification, conditionAssessment: conditionAssessment("p2") } });
    expect(retried.inspection).toEqual(inspection);
    expect(retried.result?.conditionAssessment).toEqual(conditionAssessment("p2"));
    expect(retried.result?.conditionAssessment).not.toHaveProperty("confirmed");
    expect(saveExistingLookup(retried).ok).toBe(true);
    expect(getLookup(saved.value.id)?.inspection).toEqual(inspection);
  });

  it.each(["photo-1", "missing-photo"])("omits invalid condition references at creation and persisted restore: %s", (photoId) => {
    const result = { ...identification, conditionAssessment: conditionAssessment(photoId) };
    const saved = createLookup({ ...state, result });
    expect(saved.ok).toBe(true);
    expect(saved.value.result).not.toHaveProperty("conditionAssessment");
    // Simulate an older/untrusted saved record that bypassed the current write boundary.
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([{ ...saved.value, result, inspection, reviewStatus: "confirmed" }]));
    const reopened = getLookup(saved.value.id)!;
    expect(reopened.result?.partName).toBe(identification.partName);
    expect(reopened.result).not.toHaveProperty("conditionAssessment");
    expect(reopened.inspection).toEqual(inspection);
    expect(reopened.reviewStatus).toBe("confirmed");
  });

  it("checks the retry's actual replacement group and keeps human work when condition links no longer match", () => {
    const saved = createLookup({ ...state, result: identification }).value;
    const retried = withRetriedLookupResult({ ...saved, inspection }, {
      frame: state.frame, photos: [{ ...state.photos![0], id: "new-overview" }],
      result: { ...identification, conditionAssessment: conditionAssessment("p0") },
    });
    expect(retried.result?.partName).toBe(identification.partName);
    expect(retried.result).not.toHaveProperty("conditionAssessment");
    expect(retried.inspection).toEqual(inspection);
    const updated = updateLookupResult(saved.id, { ...identification, conditionAssessment: conditionAssessment("not-saved") });
    expect(updated.ok).toBe(true);
    expect(updated.value?.result).not.toHaveProperty("conditionAssessment");
  });

  it("accepts photo-1 only for the retained legacy original, not a missing second view or placeholder", () => {
    const saved = createLookup({ frame: state.frame, result: { ...identification, conditionAssessment: conditionAssessment("photo-1") } }).value;
    expect(getLookup(saved.id)?.result?.conditionAssessment).toEqual(conditionAssessment("photo-1"));
    expect(normalizeLookup({ ...saved, result: { ...identification, conditionAssessment: conditionAssessment("photo-2") } })?.result).not.toHaveProperty("conditionAssessment");
    expect(normalizeLookup({ ...saved, frame: { ...state.frame, imageBase64: "placeholder" } })?.result).not.toHaveProperty("conditionAssessment");
    expect(normalizeLookup({ ...saved, photos: [] })?.result).not.toHaveProperty("conditionAssessment");
  });
});
