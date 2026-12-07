import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFocusedScanCrop } from "../lib/focusCrop";
import { prepareRetryFrame } from "../lib/retryFrame";
import type { IdentificationResult, IsolatedObject } from "../types";
import { identifyCapturedFrame } from "./aiService";
import { readCloudLookup } from "./cloudHistory";
import { getCloudSyncStatus } from "./cloudSync";
import { analyzeScenePart } from "./scenePart";
import { createLookup } from "./storage";

vi.mock("../lib/focusCrop", () => ({ createFocusedScanCrop: vi.fn() }));
vi.mock("../lib/retryFrame", () => ({ prepareRetryFrame: vi.fn() }));
vi.mock("./aiService", () => ({ identifyCapturedFrame: vi.fn() }));
vi.mock("./cloudHistory", () => ({ readCloudLookup: vi.fn() }));
vi.mock("./cloudSync", () => ({ getCloudSyncStatus: vi.fn() }));

const frame = { imageBase64: "data:image/jpeg;base64,b3JpZ2luYWw=", capturedAt: "2026-12-06T10:00:00Z" };
const cropImage = "data:image/jpeg;base64,Y3JvcA==";
const part: IsolatedObject = {
  name: "Alternator", category: "electrical", primary: true, focusMode: "crop", isolatedImageBase64: "",
  focusBox: { x: 0.2, y: 0.2, width: 0.5, height: 0.5, confidence: 1 },
};
const result: IdentificationResult = {
  partName: "Alternator", confidence: "high", scanCategory: "electrical", candidateMatches: [], whatItDoes: "Charges the battery.",
  visibleObservations: [], evidenceRegions: [], concerns: [], safetyTriage: "can_help", isSafetyCritical: false,
  nextAction: "Check the label.", needsBetterPhoto: false, evidence: [], sourceLinks: [],
};
const parent = { frame, analysisAttemptId: "parent-analysis" };
const current = () => true;
const parentId = "saved-parent";

describe("analyzeScenePart", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    vi.stubGlobal("crypto", webcrypto);
    vi.mocked(prepareRetryFrame).mockImplementation(async (photo) => {
      if (photo.imageBase64.startsWith("https:")) throw new Error("The photo link expired.");
      return photo;
    });
    vi.mocked(createFocusedScanCrop).mockResolvedValue(cropImage);
    vi.mocked(identifyCapturedFrame).mockResolvedValue(result);
    vi.mocked(getCloudSyncStatus).mockReturnValue({ configured: false, message: "Cloud disabled." });
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each([false, true])("reopens the saved part before trying to download an expired parent (cloud restore: %s)", async (cloudRestore) => {
    const candidate = await analyzeScenePart(parent, part, current, parentId);
    expect(candidate).not.toBeNull();
    const saved = createLookup(candidate!.scanState, candidate!.reservedId);
    expect(saved.ok).toBe(true);
    if (cloudRestore) {
      localStorage.clear();
      vi.mocked(getCloudSyncStatus).mockReturnValue({ configured: true, message: "Cloud configured." });
      vi.mocked(readCloudLookup).mockResolvedValue({ ok: true, value: saved.value });
    }
    vi.mocked(prepareRetryFrame).mockClear();
    vi.mocked(identifyCapturedFrame).mockClear();
    const expired = { ...parent, frame: { ...frame, imageBase64: "https://photos.example.test/expired.jpg" } };
    const reopened = await analyzeScenePart(expired, part, current, parentId);
    expect(reopened?.lookupId).toBe(saved.value.id);
    expect(reopened?.result.partName).toBe("Alternator");
    expect(prepareRetryFrame).not.toHaveBeenCalled();
    expect(identifyCapturedFrame).not.toHaveBeenCalled();
  });

  it("keeps the exact crop for a partial component", async () => {
    await analyzeScenePart(parent, part, current, parentId);
    expect(createFocusedScanCrop).toHaveBeenCalledWith(frame.imageBase64, part.focusBox, "selection");
    expect(identifyCapturedFrame).toHaveBeenCalledWith(frame, expect.objectContaining({ imageBase64: cropImage }), undefined,
      expect.objectContaining({ selectedPart: expect.objectContaining({ photoId: "photo-1", cropPhotoId: "photo-2" }) }));
  });

  it("analyzes a full-frame component using just its original photo", async () => {
    const whole = { ...part, focusBox: { ...part.focusBox, x: 0, y: 0, width: 1, height: 1 } };
    const analysis = await analyzeScenePart(parent, whole, current, parentId);
    const photos = [{ ...frame, id: "photo-1", label: "overview" }];
    const selectedPart = { photoId: "photo-1", rectangle: { x: 0, y: 0, width: 1, height: 1 } };
    expect(createFocusedScanCrop).not.toHaveBeenCalled();
    expect(identifyCapturedFrame).toHaveBeenCalledWith(frame, undefined, undefined, expect.objectContaining({ photos, selectedPart }));
    expect(analysis?.scanState).toMatchObject({ photos, selectedPart, focusMode: "full_frame" });
    expect(createLookup(analysis!.scanState, analysis!.reservedId).ok).toBe(true);
  });
});
