import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setActiveAccount } from "../lib/accountScope";
import { PROFESSIONAL_SAFETY_ACTION } from "../lib/safetyGuidance";
import type { IdentificationResult, IsolatedObject, ScanAnalysisState } from "../types";
import { createLookup, getLookup } from "./storage";
import { analyzeScenePart, buildInstantPartScanState } from "./scenePart";

const mocks = vi.hoisted(() => ({
  identifyCapturedFrame: vi.fn(),
  createFocusedScanCrop: vi.fn(),
}));

vi.mock("./aiService", () => ({
  identifyCapturedFrame: mocks.identifyCapturedFrame,
}));

vi.mock("../lib/focusCrop", () => ({
  createFocusedScanCrop: mocks.createFocusedScanCrop,
}));

const samplePng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
const sampleCutoutPng = "data:image/png;base64,aGVsbG8=";

const parentResult: IdentificationResult = {
  partName: "Engine assembly",
  confidence: "high",
  scanCategory: "engine",
  candidateMatches: [],
  whatItDoes: "Converts fuel into mechanical power for the vehicle.",
  visibleObservations: ["Intake manifold and belt-driven accessories are visible."],
  evidenceRegions: [],
  sceneObjects: [
    {
      name: "Alternator",
      category: "electrical",
      regionLabel: "front right",
      primary: false,
      rectangle: { x: 0.6, y: 0.25, width: 0.25, height: 0.3 },
    },
    {
      name: "Fuel rail",
      category: "fuel",
      regionLabel: "upper center",
      primary: false,
      rectangle: { x: 0.2, y: 0.15, width: 0.35, height: 0.18 },
    },
  ],
  concerns: ["Light grime around the accessory drive."],
  safetyTriage: "can_help",
  isSafetyCritical: false,
  nextAction: "Inspect specific components closely before ordering parts.",
  needsBetterPhoto: false,
  evidence: ["Engine block, intake runners, and belt pulley are visible."],
  sourceLinks: [],
};

function makeParentScan(overrides: Partial<ScanAnalysisState> = {}): ScanAnalysisState {
  const frame = { imageBase64: samplePng, capturedAt: "2026-12-06T12:00:00.000Z" };
  return {
    analysisAttemptId: "attempt-parent-1",
    frame,
    photos: [{ ...frame, id: "photo-1", label: "overview" }],
    photoRelationship: "unknown",
    result: parentResult,
    vehicleContext: { year: "2018", make: "Honda", model: "Civic" },
    provenance: { analysisSource: "ai_detection", captureMode: "camera", savedAt: "2026-12-06T12:00:01.000Z" },
    ...overrides,
  };
}

function makeObject(overrides: Partial<IsolatedObject> = {}): IsolatedObject {
  return {
    name: "Alternator",
    category: "electrical",
    focusBox: { x: 0.6, y: 0.25, width: 0.25, height: 0.3, confidence: 0.9 },
    isolatedImageBase64: sampleCutoutPng,
    focusMode: "mask",
    primary: false,
    ...overrides,
  };
}

describe("scenePart", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "false");
    localStorage.clear();
    setActiveAccount("scene-part-test-user");
    mocks.createFocusedScanCrop.mockResolvedValue(sampleCutoutPng);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("builds a valid saved-part scan state immediately without calling /api/identify", async () => {
    const built = await buildInstantPartScanState(makeParentScan(), makeObject(), "parent-lookup-1");

    expect(mocks.identifyCapturedFrame).not.toHaveBeenCalled();
    expect(built).not.toBeNull();
    expect(built!.reservedId).toMatch(/^part-chat-[a-f0-9]{64}$/);
    expect(built!.scanState.photos).toHaveLength(2);
    expect(built!.scanState.photos?.[0].id).toBe("photo-1");
    expect(built!.scanState.photos?.[1]).toMatchObject({
      id: "selected-crop",
      label: "close_up",
      imageBase64: sampleCutoutPng,
    });
    expect(built!.scanState.selectedPart).toEqual({
      photoId: "photo-1",
      cropPhotoId: "selected-crop",
      rectangle: { x: 0.6, y: 0.25, width: 0.25, height: 0.3 },
    });
    expect(built!.scanState.result).toMatchObject({
      partName: "Alternator",
      scanCategory: "electrical",
      confidence: "medium",
      fitmentConfidence: "needs_vehicle_context",
    });
    expect(built!.scanState.result?.whatItDoes).toContain("front right");
    expect(built!.scanState.result?.visibleObservations[0]).toContain("Alternator");
    expect(built!.scanState.provenance?.analysisSource).toBe("cached_match");

    const saved = createLookup(built!.scanState, built!.reservedId);
    expect(saved.ok).toBe(true);
    expect(getLookup(built!.reservedId)?.selectedPart).toEqual(built!.scanState.selectedPart);
  });

  it("omits cropPhotoId when no cutout or canvas crop is available so createLookup still succeeds", async () => {
    mocks.createFocusedScanCrop.mockResolvedValueOnce(null);
    const built = await buildInstantPartScanState(
      makeParentScan(),
      makeObject({ focusMode: "crop", isolatedImageBase64: "" }),
      "parent-lookup-1",
    );

    expect(mocks.identifyCapturedFrame).not.toHaveBeenCalled();
    expect(built).not.toBeNull();
    expect(built!.scanState.photos).toHaveLength(1);
    expect(built!.scanState.selectedPart).toEqual({
      photoId: "photo-1",
      rectangle: { x: 0.6, y: 0.25, width: 0.25, height: 0.3 },
    });
    expect(built!.scanState.selectedPart).not.toHaveProperty("cropPhotoId");

    const saved = createLookup(built!.scanState, built!.reservedId);
    expect(saved.ok).toBe(true);
  });

  it("applies safety-critical guidance when selecting a safety-related scene component", async () => {
    const built = await buildInstantPartScanState(
      makeParentScan(),
      makeObject({
        name: "Fuel rail",
        category: "fuel",
        focusBox: { x: 0.2, y: 0.15, width: 0.35, height: 0.18, confidence: 0.85 },
      }),
      "parent-lookup-1",
    );

    expect(built).not.toBeNull();
    expect(built!.scanState.result).toMatchObject({
      partName: "Fuel rail",
      scanCategory: "fuel",
      isSafetyCritical: true,
      safetyTriage: "needs_professional",
      nextAction: PROFESSIONAL_SAFETY_ACTION,
    });
  });

  it("drops foreign multi-photo photoReview entries while keeping vehicle and job metadata", async () => {
    const scan = makeParentScan({
      jobId: "job-42",
      orgId: "org-7",
      result: {
        ...parentResult,
        photoReview: {
          version: 1,
          photos: [
            { photoId: "photo-1", status: "observations_returned", summary: "Overview." },
            { photoId: "other-angle", status: "limited_view", summary: "Side angle." },
          ],
          disagreements: [],
        },
      },
    });
    const built = await buildInstantPartScanState(scan, makeObject(), "parent-lookup-1");

    expect(built).not.toBeNull();
    expect(built!.scanState.result?.photoReview).toBeUndefined();
    expect(built!.scanState.jobId).toBe("job-42");
    expect(built!.scanState.orgId).toBe("org-7");
    expect(built!.scanState.vehicleContext).toEqual({ year: "2018", make: "Honda", model: "Civic" });
    expect(createLookup(built!.scanState, built!.reservedId).ok).toBe(true);
  });

  it("does not block an explicit deep re-scan after saving an instant part chat, and reuses the deep scan once saved", async () => {
    const scan = makeParentScan();
    const obj = makeObject();

    const instant = await buildInstantPartScanState(scan, obj, "parent-lookup-1");
    expect(instant).not.toBeNull();
    expect(createLookup(instant!.scanState, instant!.reservedId).ok).toBe(true);

    const deepResult: IdentificationResult = {
      ...parentResult,
      partName: "Alternator (deep re-scan)",
      scanCategory: "electrical",
    };
    mocks.identifyCapturedFrame.mockResolvedValueOnce(deepResult);

    const deep = await analyzeScenePart(scan, obj, () => true, "parent-lookup-1");
    expect(mocks.identifyCapturedFrame).toHaveBeenCalledTimes(1);
    expect(deep).not.toBeNull();
    expect(deep!.reservedId).toMatch(/^part-[a-f0-9]{64}$/);
    expect(deep!.reservedId).not.toBe(instant!.reservedId);
    expect(createLookup(deep!.scanState, deep!.reservedId).ok).toBe(true);

    const reopened = await buildInstantPartScanState(scan, obj, "parent-lookup-1");
    expect(reopened?.reservedId).toBe(deep!.reservedId);
    expect(reopened?.scanState.result?.partName).toBe("Alternator (deep re-scan)");
    expect(mocks.identifyCapturedFrame).toHaveBeenCalledTimes(1);
  });

  it("does not misattribute parent photo-2 photoReview or conditionAssessment findings to the synthetic crop", async () => {
    const scan = makeParentScan({
      photos: [
        { imageBase64: samplePng, capturedAt: "2026-12-06T12:00:00.000Z", id: "photo-1", label: "overview" },
        { imageBase64: samplePng, capturedAt: "2026-12-06T12:00:01.000Z", id: "photo-2", label: "close_up" },
      ],
      result: {
        ...parentResult,
        photoReview: {
          version: 1,
          photos: [
            { photoId: "photo-1", status: "observations_returned", summary: "Engine bay overview." },
            { photoId: "photo-2", status: "observations_returned", summary: "Parent second angle showing oil seepage." },
          ],
          disagreements: [],
        },
        conditionAssessment: {
          version: 1,
          observations: [
            { id: "obs-1", text: "Wet oil stain on lower pulley", photoIds: ["photo-2"] },
          ],
          possibleCauses: [{ text: "Gasket wear", observationIds: ["obs-1"] }],
          unknowns: [],
        },
      },
    });
    const built = await buildInstantPartScanState(scan, makeObject(), "parent-lookup-1");

    expect(built).not.toBeNull();
    expect(built!.scanState.selectedPart?.cropPhotoId).toBe("selected-crop");
    expect(built!.scanState.result?.photoReview).toBeUndefined();
    expect(built!.scanState.result?.conditionAssessment).toBeUndefined();
  });

  it("returns null when parent result, frame, or focus box is invalid", async () => {
    await expect(buildInstantPartScanState(makeParentScan({ result: undefined }), makeObject())).resolves.toBeNull();
    await expect(
      buildInstantPartScanState(makeParentScan({ frame: { imageBase64: "not-an-image", capturedAt: "2026-12-06T12:00:00.000Z" } }), makeObject()),
    ).resolves.toBeNull();
    await expect(
      buildInstantPartScanState(makeParentScan(), makeObject({ focusBox: { x: 1, y: 0.2, width: 0.2, height: 0.2, confidence: 0.9 } })),
    ).resolves.toBeNull();
    expect(mocks.identifyCapturedFrame).not.toHaveBeenCalled();
  });
});
