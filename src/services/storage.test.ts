import { accountStorageKey, setActiveAccount } from "../lib/accountScope";
import {
  detectLegacyScans,
  importLegacyScans,
  appendChatMessages,
  createChatMessage,
  createLookup,
  saveLookupInspection,
  saveExistingLookup,
  deleteLookup,
  getLookup,
  getLookups,
  readLookups,
  LOOKUPS_STORAGE_KEY,
  MAX_SAVED_LOOKUPS,
  scanStateFromLookup,
  updateLookup,
  updateLookupResult,
  withRetriedLookupResult,
  recordCloudSaveAttempt,
  recordLookupAnalysisFailure,
  subscribeToLookupChanges,
} from "./storage";
import type { IdentifyModelRun, ScanAnalysisState } from "../types";
import { emptyPartInspection } from "../lib/partInspection";
import { inspectionDraftKey } from "./inspectionDraft";
import { confirmVehicleContextField } from "../lib/vehicleContext";
import { PROFESSIONAL_SAFETY_ACTION } from "../lib/safetyGuidance";

describe("reserved component scan identities", () => {
  it("recovers the same saved evidence without duplicating or replacing the original analysis", () => {
    const photos = [{ id: "one", label: "overview" as const, capturedAt: "2026-11-05T00:00:00Z", imageBase64: "data:image/jpeg;base64,b25l" }];
    const first = createLookup({ frame: photos[0], photos }, "reserved-component-scan");
    expect(first.ok).toBe(true);
    expect(createLookup({ frame: photos[0], photos }, "reserved-component-scan")).toEqual(first);
    expect(getLookups().filter((lookup) => lookup.id === "reserved-component-scan")).toHaveLength(1);
    const changed = [{ ...photos[0], imageBase64: "data:image/jpeg;base64,dHdv" }];
    expect(createLookup({ frame: changed[0], photos: changed }, "reserved-component-scan").ok).toBe(false);
    expect(getLookup("reserved-component-scan")?.photos).toEqual(photos);
  });

  it("rejects reserved-id recovery when vehicle context or job differs despite identical photos", () => {
    const frame = { capturedAt: "2026-11-05T00:00:00Z", imageBase64: "data:image/jpeg;base64,b25l" };
    const context = confirmVehicleContextField({ make: "Toyota", mileage: "120000", mileageUnit: "mi" }, "mileage", true, "2026-11-05T12:00:00.000Z");
    const saved = createLookup({ frame, vehicleContext: context, jobId: "job-one" }, "reserved-vehicle-scan");
    expect(saved.ok).toBe(true);
    expect(createLookup({ frame, vehicleContext: { ...context, make: "Honda" }, jobId: "job-one" }, "reserved-vehicle-scan").ok).toBe(false);
    expect(createLookup({ frame, vehicleContext: context, jobId: "job-two" }, "reserved-vehicle-scan").ok).toBe(false);
    expect(createLookup({ frame, vehicleContext: context }, "reserved-vehicle-scan").ok).toBe(false);
    expect(createLookup({ frame, vehicleContext: { ...context, confirmedFields: undefined }, jobId: "job-one" }, "reserved-vehicle-scan").ok).toBe(false);
    expect(createLookup({ frame, vehicleContext: { ...context, make: " Toyota " }, jobId: "job-one" }, "reserved-vehicle-scan")).toEqual(saved);
    expect(getLookup(saved.value.id)).toMatchObject({ vehicleContext: context, jobId: "job-one" });
  });
});

const scanState: ScanAnalysisState = {
  frame: {
    imageBase64: "data:image/jpeg;base64,test",
    capturedAt: "2026-05-16T00:00:00.000Z",
  },
  analyzedAt: "2026-05-16T00:00:05.000Z",
  provenance: {
    analysisSource: "ai_detection",
    captureMode: "camera",
    savedAt: "2026-05-16T00:00:05.000Z",
  },
  scanQuality: {
    accepted: true,
    averageLuminance: 126,
    brightPixelRatio: 0.01,
    brightnessScore: 98,
    cameraId: "rear-camera",
    checkedAt: "2026-05-16T00:00:01.000Z",
    darkPixelRatio: 0,
    firstPass: true,
    glareScore: 95,
    gradientVariance: 240,
    motionFallback: true,
    motionScore: null,
    motionStable: true,
    objectSizeRatio: 0.05,
    sampleHeight: 72,
    sampleWidth: 96,
    sharpnessScore: 100,
    targetCenteredScore: 72,
    targetConfidence: 0.82,
    targetLocked: true,
  },
  result: {
    partName: "Alternator",
    confidence: "high",
    scanCategory: "electrical",
    candidateMatches: [
      {
        partName: "Starter motor",
        confidence: "low",
        scanCategory: "electrical",
        reason: "Also mounted nearby, but the pulley favors alternator.",
      },
    ],
    whatItDoes: "It charges the battery while the engine runs.",
    visibleObservations: ["Belt-driven housing is visible."],
    evidenceRegions: [
      {
        label: "Pulley",
        observation: "Belt-driven housing is visible.",
        regionLabel: "Scanned area",
      },
    ],
    concerns: [],
    safetyTriage: "can_help",
    isSafetyCritical: false,
    nextAction: "Take another photo if needed.",
    needsBetterPhoto: false,
    evidence: ["The pulley and housing match an alternator."],
    sourceLinks: [
      {
        label: "Search this part",
        url: "https://www.google.com/search?q=Alternator%20car%20part",
        sourceType: "search",
      },
    ],
    modelRun: {
      provider: "huggingface",
      model: "Qwen/Qwen2.5-VL-7B-Instruct",
      latencyMs: 1234,
      fallbackReason: "rate_limited",
      ocrUsed: false,
    },
  },
};

describe("storage", () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("restores distinct bounds for same-name components after reopening a scan", () => {
    const objects = [0.12, 0.34].map(x => ({
      name: "Connector", category: "electrical", regionLabel: "upper left", primary: false,
      rectangle: { x, y: .1, width: .12, height: .16 },
    }));
    const saved = createLookup({ ...scanState, result: { ...scanState.result!, sceneObjects: objects } });
    expect(saved.ok).toBe(true);
    expect(getLookup(saved.value.id)?.result?.sceneObjects).toEqual(objects);
  });

  it("reopens account scans with the obsolete guest flag without importing or changing guest records", () => {
    vi.stubEnv("VITE_DEEPSPEC_GUEST_PREVIEW", "true");
    const guestKey = "deep-spec:guest-preview:retired-browser-id:deep-spec:lookups";
    const guestBytes = JSON.stringify([{ ...scanState, id: "guest-record" }]);
    localStorage.setItem(guestKey, guestBytes);
    setActiveAccount("private-owner");
    const ownerScan = createLookup(scanState).value;
    expect(appendChatMessages(ownerScan.id, [createChatMessage("assistant", "Account reply\n\nWith paragraphs")]).ok).toBe(true);
    setActiveAccount(null);
    expect(getLookup(ownerScan.id)).toBeNull();
    expect(createLookup(scanState).ok).toBe(false);
    setActiveAccount("other-owner");
    expect(getLookup(ownerScan.id)).toBeNull();
    expect(getLookup("guest-record")).toBeNull();
    setActiveAccount("private-owner");
    expect(getLookup(ownerScan.id)?.chatHistory[0].content).toBe("Account reply\n\nWith paragraphs");
    expect(getLookup("guest-record")).toBeNull();
    expect(localStorage.getItem(guestKey)).toBe(guestBytes);
  });

  it("isolates scans and chat while preserving another account and unassigned records", () => {
    const legacy = JSON.stringify([{ id: "unassigned-record" }]);
    localStorage.setItem(LOOKUPS_STORAGE_KEY, legacy);
    setActiveAccount("owner-a");
    const saved = createLookup(scanState);
    expect(saved.ok).toBe(true);
    appendChatMessages(saved.value.id, [createChatMessage("user", "Private shop question")]);
    setActiveAccount("owner-b");
    expect(getLookups()).toEqual([]);
    expect(getLookup(saved.value.id)).toBeNull();
    setActiveAccount(null);
    expect(getLookups()).toEqual([]);
    expect(createLookup(scanState).ok).toBe(false);
    setActiveAccount("owner-a");
    expect(getLookups()).toHaveLength(1);
    expect(getLookup(saved.value.id)?.chatHistory).toEqual(expect.arrayContaining([
      expect.objectContaining({ content: "Private shop question" }),
    ]));
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(legacy);
  });

  it("notifies only the subscribed account and stops notifying after cleanup", () => {
    const listener = vi.fn();
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const unsubscribe = subscribeToLookupChanges(listener);
    createLookup(scanState);
    expect(listener).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
    expect(listener).toHaveBeenCalledTimes(2);
    setActiveAccount("different-owner");
    createLookup(scanState);
    window.dispatchEvent(new StorageEvent("storage", { key: accountStorageKey(LOOKUPS_STORAGE_KEY), storageArea: localStorage }));
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("rejects writes using another account's scan ID and retains both accounts' records", () => {
    setActiveAccount("owner-a");
    const first = createLookup(scanState).value;
    appendChatMessages(first.id, [createChatMessage("user", "Owner A private chat")]);
    const firstKey = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const firstBytes = localStorage.getItem(firstKey);
    setActiveAccount("owner-b");
    const second = createLookup(scanState).value;
    const secondKey = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const secondBytes = localStorage.getItem(secondKey);

    expect(updateLookup(first.id, { notes: "Other account overwrite" }).ok).toBe(false);
    expect(updateLookupResult(first.id, scanState.result!).ok).toBe(false);
    expect(appendChatMessages(first.id, [createChatMessage("user", "Other account message")]).ok).toBe(false);
    expect(deleteLookup(first.id).ok).toBe(false);
    expect(localStorage.getItem(firstKey)).toBe(firstBytes);
    expect(localStorage.getItem(secondKey)).toBe(secondBytes);
    expect(getLookups().map(({ id }) => id)).toEqual([second.id]);

    setActiveAccount(null);
    expect(getLookup(first.id)).toBeNull();
    expect(getLookup(second.id)).toBeNull();
    setActiveAccount("owner-a");
    expect(getLookup(first.id)?.chatHistory[0]?.content).toBe("Owner A private chat");
    expect(getLookup(second.id)).toBeNull();
  });

  it.each(["scan", "inspection", "chat"] as const)("retains %s cloud receipts after reading storage and rejects obsolete completions", (scope) => {
    const saved = createLookup(scanState).value;
    const receipt = { attemptId: "attempt-1", attemptedAt: new Date().toISOString(), status: "unconfirmed" as const, scope };
    expect(recordCloudSaveAttempt(saved.id, receipt)).toBe(true);
    expect(getLookup(saved.id)?.cloudSave).toEqual(receipt);
    updateLookup(saved.id, { notes: "New bench observation" });
    expect(recordCloudSaveAttempt(saved.id, { ...receipt, status: "acknowledged" }, receipt.attemptId)).toBe(false);
    expect(getLookup(saved.id)?.cloudSave).toBeUndefined();
    expect(getLookup(saved.id)?.notes).toBe("New bench observation");
    recordCloudSaveAttempt(saved.id, { ...receipt, attemptId: "attempt-2" });
    expect(recordCloudSaveAttempt(saved.id, { ...receipt, status: "acknowledged" }, receipt.attemptId)).toBe(false);
    deleteLookup(saved.id);
    expect(recordCloudSaveAttempt(saved.id, receipt)).toBe(false);
    expect(getLookups()).toEqual([]);
  });

  it("uses a validated lookup snapshot without rereading it and still merges separately saved chat", () => {
    const saved = createLookup(scanState).value;
    const snapshot = readLookups();
    expect(snapshot.ok).toBe(true);
    const chat = createChatMessage("user", "New separate chat message");
    localStorage.setItem(accountStorageKey(`deep-spec:chat:${saved.id}`), JSON.stringify([chat]));
    const reads = vi.spyOn(Storage.prototype, "getItem");
    expect(getLookup(saved.id, snapshot.value)?.chatHistory).toEqual([chat]);
    expect(reads).not.toHaveBeenCalledWith(accountStorageKey(LOOKUPS_STORAGE_KEY));
    expect(reads).toHaveBeenCalledWith(accountStorageKey(`deep-spec:chat:${saved.id}`));
  });

  it.each(["notes", "result", "chat", "copy", "inspection"])("invalidates cloud confirmation after a %s change", (mutation) => {
    const saved = createLookup(scanState).value;
    recordCloudSaveAttempt(saved.id, { attemptId: "ack", attemptedAt: new Date().toISOString(), status: "acknowledged", scope: "scan" });
    if (mutation === "notes") updateLookup(saved.id, { notes: "New note" });
    if (mutation === "result") updateLookupResult(saved.id, scanState.result!);
    if (mutation === "chat") appendChatMessages(saved.id, [createChatMessage("user", "New question")]);
    if (mutation === "copy") saveExistingLookup(getLookup(saved.id)!);
    if (mutation === "inspection") saveLookupInspection(saved.id, { ...emptyPartInspection, inspectorName: "Sam", confirmedPartName: "Alternator", identityEvidence: "Stamped marking" });
    expect(getLookup(saved.id)?.cloudSave).toBeUndefined();
  });

  it("preserves the Gemini scan inputs on reopen and ignores extraneous or impossible fields", () => {
    const selectionInput = { originals: 2, view: "located_crop", epa: "options" } as const;
    const run = { ...scanState.result!.modelRun!, provider: "gemini" as const, runId: "run-test", selectionInput };
    function reopen(modelRun: IdentifyModelRun) {
      const saved = createLookup({ ...scanState, result: { ...scanState.result!, modelRun } }).value;
      const input = getLookup(saved.id)?.result?.modelRun?.selectionInput;
      const raw = JSON.parse(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))!);
      const record = raw.find((item: { id: string }) => item.id === saved.id);
      expect(record.result.modelRun.selectionInput).toEqual(input);
      return input;
    }
    const extra = { ...selectionInput, notes: "Do not restore", image: "omitted" };
    expect(reopen({ ...run, selectionInput: extra })).toEqual(selectionInput);
    expect(extra.notes).toBe("Do not restore");
    expect(reopen({ ...run, provider: "groq" })).toBeUndefined();
    for (const originals of [0, 1.5, 4, 10]) {
      expect(reopen({ ...run, selectionInput: { ...selectionInput, originals } })).toBeUndefined();
    }
    expect(reopen({ ...run, selectionInput: { ...selectionInput, originals: 4, view: "box" } })).toMatchObject({ originals: 4 });
  });

  it("keeps run provenance and failed retry records without replacing the successful prediction", () => {
    const result = { ...scanState.result!, modelRun: { ...scanState.result!.modelRun!, runId: "run-1", promptVersion: "prompt-1", pipelineVersion: "pipeline-1" } };
    const saved = createLookup({ ...scanState, result, analysisAttemptId: "request-1" }).value;
    expect(getLookup(saved.id)?.result?.modelRun).toMatchObject({ runId: "run-1", promptVersion: "prompt-1", pipelineVersion: "pipeline-1" });
    recordLookupAnalysisFailure(saved.id, { attemptId: "request-2", errorCode: "network", errorMessage: "Offline", attemptedAt: "2026-09-27T00:00:00Z" });
    const reloaded = getLookup(saved.id)!;
    expect(reloaded.result?.partName).toBe(result.partName);
    expect(reloaded.analysisFailures).toEqual([{ attemptId: "request-2", errorCode: "network", errorMessage: "Offline", attemptedAt: "2026-09-27T00:00:00Z" }]);
    expect(scanStateFromLookup(reloaded).analysisAttemptId).toBe("request-1");
    const failed = createLookup({ ...scanState, result: undefined, analysisAttemptId: "first-failure", errorCode: "network", errorMessage: "Offline" }).value;
    updateLookupResult(failed.id, result);
    expect(getLookup(failed.id)?.analysisFailures?.[0].attemptId).toBe("first-failure");
    expect(getLookup(failed.id)?.result?.modelRun?.runId).toBe("run-1");
  });

  it("creates and reads a saved lookup", () => {
    const result = createLookup(scanState);

    expect(result.ok).toBe(true);
    expect(getLookups()).toHaveLength(1);
    expect(getLookup(result.value.id)?.result?.partName).toBe("Alternator");
    expect(getLookup(result.value.id)).toMatchObject({
      scanCategory: "electrical",
      scanQuality: {
        brightnessScore: 98,
        cameraId: "rear-camera",
        sharpnessScore: 100,
      },
      result: {
        modelRun: {
          provider: "huggingface",
          model: "Qwen/Qwen2.5-VL-7B-Instruct",
          fallbackReason: "rate_limited",
        },
      },
      provenance: {
        analysisSource: "ai_detection",
        captureMode: "camera",
        savedAt: "2026-05-16T00:00:05.000Z",
      },
      trainingLabel: "Alternator",
      trainingStatus: "raw_unreviewed",
    });
  });

  it("preserves focused item metadata and isolated output", () => {
    const result = createLookup({
      ...scanState,
      focusBox: {
        confidence: 0.92,
        height: 0.42,
        width: 0.38,
        x: 0.22,
        y: 0.18,
      },
      focusMode: "mask",
      isolatedImageBase64: "data:image/png;base64,isolated-output",
    });

    expect(result.ok).toBe(true);
    const lookup = getLookup(result.value.id);
    expect(lookup).toMatchObject({
      focusBox: {
        confidence: 0.92,
        height: 0.42,
        width: 0.38,
        x: 0.22,
        y: 0.18,
      },
      focusMode: "mask",
      isolatedImageBase64: "data:image/png;base64,isolated-output",
    });
    expect(scanStateFromLookup(lookup!)).toMatchObject({
      focusMode: "mask",
      isolatedImageBase64: "data:image/png;base64,isolated-output",
    });
  });

  it("updates rating, correction, and notes", () => {
    const lookup = createLookup(scanState).value;

    const result = updateLookup(lookup.id, {
      rating: "down",
      correction: "It was the power steering pump.",
      notes: "Passenger side of engine bay.",
    });

    expect(result.ok).toBe(true);
    expect(getLookup(lookup.id)).toMatchObject({
      rating: "down",
      correction: "It was the power steering pump.",
      notes: "Passenger side of engine bay.",
      scanCategory: "steering",
      trainingLabel: "It was the power steering pump.",
      trainingStatus: "user_corrected",
    });
  });

  // A correction's category overrides the model's. Keywords used to match inside other words
  // ("oil" in "coil", "gas" in "gasket", "body" in "throttle body").
  it.each([
    ["Ignition coil", "electrical"], // no category word → keeps the model's category
    ["Coil spring", "suspension"],
    ["Clock spring", "airbag"],
    ["Valve cover gasket", "engine"],
    ["Head gasket", "engine"],
    ["Throttle body", "engine"],
    ["Oil filter", "engine"],
    ["Oil pan", "engine"],
    ["Coolant reservoir", "engine"],
    ["Rear brake pads", "brakes"],
    ["Gas tank strap", "fuel"],
    ["Fuel injectors", "fuel"],
    ["Oil leak at the drain plug", "leak"],
    ["Front door panel", "body"],
    ["It was the power steering pump.", "steering"],
  ])("files the correction %j under %s", (correction, category) => {
    const lookup = createLookup(scanState).value;
    updateLookup(lookup.id, { correction });
    expect(getLookup(lookup.id)?.scanCategory).toBe(category);
  });

  it("preserves shop job context and mechanic-grade result fields", () => {
    const lookup = createLookup({
      ...scanState,
      customerVisibleReport: {
        generatedAt: "2026-05-16T00:00:06.000Z",
        summary: "Customer safe summary.",
        title: "Customer report",
      },
      jobId: "11111111-1111-4111-8111-111111111111",
      orgId: "00000000-0000-4000-8000-000000000001",
      reviewStatus: "needs_review",
      vehicleContext: {
        jobTitle: "Alternator job",
        make: "Toyota",
        model: "Camry",
        symptom: "Battery light.",
        technicianName: "Sam",
        year: "2014",
      },
      result: {
        ...scanState.result!,
        candidateParts: [
          {
            confidence: "high",
            evidence: ["Pulley and vented housing."],
            partName: "Alternator",
            scanCategory: "electrical",
          },
        ],
        fitmentConfidence: "needs_vehicle_context",
        primaryPart: {
          confidence: "high",
          evidence: ["Pulley and vented housing."],
          partName: "Alternator",
          scanCategory: "electrical",
        },
        requiredNextEvidence: ["VIN", "label photo"],
      },
    }).value;

    expect(getLookup(lookup.id)).toMatchObject({
      customerVisibleReport: {
        title: "Customer report",
      },
      jobId: "11111111-1111-4111-8111-111111111111",
      orgId: "00000000-0000-4000-8000-000000000001",
      reviewStatus: "needs_review",
      result: {
        candidateParts: [
          {
            partName: "Alternator",
          },
        ],
        fitmentConfidence: "needs_vehicle_context",
        requiredNextEvidence: ["VIN", "label photo"],
      },
      vehicleContext: {
        technicianName: "Sam",
      },
    });
  });

  it("round trips exact vehicle confirmations, mileage units and modifications without promoting legacy facts", () => {
    let context = confirmVehicleContextField({ make: "Toyota", model: "Camry", mileage: "120000", mileageUnit: "mi", modifications: { status: "modified", details: "Aftermarket intake" }, customerName: "Customer", symptom: "Rattle" }, "mileage", true, "2026-11-05T12:00:00.000Z");
    context = confirmVehicleContextField(context, "modifications", true, "2026-11-05T12:00:00.000Z");
    const saved = createLookup({ ...scanState, vehicleContext: context });
    expect(saved.ok).toBe(true);
    expect(getLookup(saved.value.id)?.vehicleContext).toEqual(context);
    expect(scanStateFromLookup(getLookup(saved.value.id)!)?.vehicleContext).toEqual(context);
    expect(getLookup(saved.value.id)?.vehicleContext?.confirmedFields?.make).toBeUndefined();
  });

  it("drops stale vehicle confirmations on restore while retaining the scan and useful facts", () => {
    const context = confirmVehicleContextField({ engine: "2.0L", mileage: "120000", mileageUnit: "mi" }, "engine", true, "2026-11-05T12:00:00.000Z");
    const saved = createLookup({ ...scanState, vehicleContext: context }).value;
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([{ ...saved, vehicleContext: { ...context, engine: "2.5L", mileageUnit: "yards", modifications: { status: "invalid" } } }]));
    expect(getLookup(saved.id)).toMatchObject({ result: { partName: "Alternator" }, vehicleContext: { engine: "2.5L", mileage: "120000" } });
    expect(getLookup(saved.id)?.vehicleContext?.confirmedFields).toBeUndefined();
    expect(getLookup(saved.id)?.vehicleContext?.mileageUnit).toBeUndefined();
  });

  it("replaces unsafe action fields when reading a legacy safety-critical scan", () => {
    const saved = createLookup(scanState).value;
    const result = { ...scanState.result!, scanCategory: "brakes", isSafetyCritical: false, safetyTriage: "can_help", nextAction: "Keep driving before driving.", requiredNextEvidence: ["Keep driving."] };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([{ ...saved, result }]));
    expect(getLookup(saved.id)?.result).toMatchObject({
      isSafetyCritical: true,
      safetyTriage: "needs_professional",
      nextAction: PROFESSIONAL_SAFETY_ACTION,
      requiredNextEvidence: [PROFESSIONAL_SAFETY_ACTION],
    });
  });

  it.each(["Unidentified car part", "Unknown component", "Not identified"])("does not let an old crop label overrule an unresolved retry for %s", (partName) => {
    const rectangle = { x: 0.1, y: 0.2, width: 0.3, height: 0.3 };
    const primary = { name: "Accelerator pedal", category: "body", primary: true,
      focusBox: { ...rectangle, confidence: 0.9 }, isolatedImageBase64: "", correctedAt: "2026-05-16T00:00:00.000Z" };
    const second = { ...primary, name: "Brake pedal", primary: false, focusBox: { ...primary.focusBox, x: 0.2, width: 0.1 } };
    const outside = { ...second, name: "Door handle", focusBox: { ...primary.focusBox, x: 0.6 } };
    const frame = { imageBase64: "data:image/jpeg;base64,YWJj", capturedAt: primary.correctedAt };
    const selectedPart = { photoId: "photo-1", rectangle };
    const saved = createLookup({ frame, selectedPart, isolatedObjects: [primary, second, outside], errorCode: "network" });
    expect(saved.ok).toBe(true);
    const result = { ...scanState.result!, partName, scanCategory: "unknown" as const,
      needsBetterPhoto: true, isSafetyCritical: true, safetyTriage: "needs_professional" as const };
    const local = withRetriedLookupResult(saved.value, { frame, selectedPart, result });
    expect(updateLookupResult(saved.value.id, result, undefined, frame, saved.value).ok).toBe(true);
    for (const lookup of [local, getLookup(saved.value.id)]) {
      expect(lookup?.isolatedObjects).toEqual([
        { ...primary, name: result.partName, category: "unknown" },
        { ...second, name: result.partName, category: "unknown" }, outside,
      ]);
      expect(lookup?.selectedPart).toEqual(selectedPart);
    }
    expect(saved.value.isolatedObjects?.[0].name).toBe("Accelerator pedal");
  });

  it("updates AI result on successful retry", () => {
    const durableRetryFrame = {
      imageBase64: "data:image/jpeg;base64,recovered-durable-frame",
      capturedAt: "2026-05-16T00:00:07.000Z",
    };
    const failedScanState: ScanAnalysisState = {
      frame: {
        imageBase64: "data:image/jpeg;base64,test",
        capturedAt: "2026-05-16T00:00:00.000Z",
      },
      errorMessage: "Connection timed out",
      errorCode: "network",
      analyzedAt: "2026-05-16T00:00:05.000Z",
    };
    const lookup = createLookup(failedScanState).value;
    expect(lookup.result).toBeUndefined();
    expect(lookup.errorMessage).toBe("Connection timed out");

    const result = updateLookupResult(lookup.id, scanState.result!, {
      analysisSource: "manual_retry",
      savedAt: "2026-05-16T00:00:06.000Z",
    }, durableRetryFrame);

    expect(result.ok).toBe(true);
    const updated = getLookup(lookup.id);
    expect(updated).toMatchObject({
      errorMessage: undefined,
      errorCode: undefined,
      provenance: {
        analysisSource: "manual_retry",
        captureMode: "camera",
        savedAt: "2026-05-16T00:00:06.000Z",
      },
      scanCategory: "electrical",
      trainingLabel: "Alternator",
    });
    expect(updated?.result?.partName).toBe("Alternator");
    expect(updated?.frame).toEqual(durableRetryFrame);
  });


  it("marks helpful scans as user-confirmed training data", () => {
    const lookup = createLookup(scanState).value;

    updateLookup(lookup.id, { rating: "up" });

    expect(getLookup(lookup.id)).toMatchObject({
      rating: "up",
      trainingLabel: "Alternator",
      trainingStatus: "user_confirmed",
    });
  });

  it("stores follow-up chat with the parent scan", () => {
    const lookup = createLookup(scanState).value;
    const userMessage = createChatMessage("user", "What does it do?".repeat(60));
    const assistantMessage = createChatMessage("assistant", "It charges the battery while the engine runs.");

    const result = appendChatMessages(lookup.id, [userMessage, assistantMessage]);

    expect(result.ok).toBe(true);
    expect(getLookup(lookup.id)?.chatHistory).toHaveLength(2);
    expect(getLookups()[0].chatHistory).toHaveLength(2);
    expect(getLookup(lookup.id)?.chatHistory[0]).toMatchObject({
      role: "user",
      content: expect.stringMatching(/^What does it do/),
    });
    expect(getLookup(lookup.id)?.chatHistory[0].content.length).toBeLessThanOrEqual(500);

    updateLookupResult(lookup.id, {
      ...scanState.result!,
      partName: "Serpentine belt",
    });

    expect(getLookups()[0].chatHistory).toHaveLength(2);
    expect(getLookup(lookup.id)?.chatHistory).toHaveLength(2);
  });

  it("preserves detailed assistant paragraphs and real research references when reopening a scan", () => {
    const lookup = createLookup(scanState).value;
    const answer = "Visible observations\n\n" + "The belt has visible edge wear. ".repeat(45).trimEnd() + "\n\nNext checks\n- Read the marking.\n- Compare the tensioner position.";
    const source = { label: "Belt reference", url: "https://example.com/reference?token=" + "a".repeat(400), sourceType: "reference" as const };
    const message = { ...createChatMessage("assistant", answer), sources: [source], searchSuggestions: "<script>must not persist</script>" };
    expect(appendChatMessages(lookup.id, [message]).ok).toBe(true);
    const saved = getLookup(lookup.id)?.chatHistory[0];
    expect(saved).toMatchObject({ content: answer, sources: [source] });
    expect(saved).not.toHaveProperty("searchSuggestions");
    expect(JSON.stringify(getLookups())).not.toContain("must not persist");
  });

  it.each([false, true])("repairs a partially persisted exchange idempotently (stale auxiliary retained: %s)", (retainStale) => {
    const saved = createLookup(scanState).value;
    const earlier = [createChatMessage("user", "Earlier question"), createChatMessage("assistant", "Earlier answer")];
    appendChatMessages(saved.id, earlier);
    const exchange = [createChatMessage("user", "Next question"), createChatMessage("assistant", "Completed answer")];
    const chatKey = accountStorageKey(`deep-spec:chat:${saved.id}`);
    const originalWrite = Storage.prototype.setItem;
    const writeSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === chatKey) throw new DOMException("Full", "QuotaExceededError");
      originalWrite.call(this, key, value);
    });
    const removeSpy = retainStale ? vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("Unavailable"); }) : null;
    try {
      expect(appendChatMessages(saved.id, exchange).ok).toBe(false);
      expect(getLookups()[0].chatHistory).toEqual([...earlier, ...exchange]);
      expect(getLookup(saved.id)?.chatHistory).toEqual([...earlier, ...exchange]);
      expect(appendChatMessages(saved.id, exchange).ok).toBe(false);
      expect(getLookups()[0].chatHistory).toEqual([...earlier, ...exchange]);
    } finally {
      writeSpy.mockRestore();
      removeSpy?.mockRestore();
    }
    expect(appendChatMessages(saved.id, exchange).ok).toBe(true);
    expect(appendChatMessages(saved.id, exchange).ok).toBe(true);
    expect(getLookup(saved.id)?.chatHistory).toEqual([...earlier, ...exchange]);
    expect(JSON.parse(localStorage.getItem(chatKey)!)).toEqual([...earlier, ...exchange]);
  });

  it("retries a failed primary write with the original message IDs", () => {
    const saved = createLookup(scanState).value;
    const exchange = [createChatMessage("user", "Question"), createChatMessage("assistant", "Answer")];
    const writeSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Full", "QuotaExceededError"); });
    expect(appendChatMessages(saved.id, exchange).ok).toBe(false);
    expect(getLookup(saved.id)?.chatHistory).toEqual([]);
    writeSpy.mockRestore();
    expect(appendChatMessages(saved.id, exchange).ok).toBe(true);
    expect(appendChatMessages(saved.id, exchange).ok).toBe(true);
    expect(getLookup(saved.id)?.chatHistory).toEqual(exchange);
  });

  it("keeps newer messages and the history cap on retry while allowing identical text with new IDs", () => {
    const saved = createLookup(scanState).value;
    const earlier = Array.from({ length: 38 }, (_, index) => createChatMessage("user", `Earlier ${index}`));
    appendChatMessages(saved.id, earlier);
    const exchange = [createChatMessage("user", "Question"), createChatMessage("assistant", "Answer")];
    appendChatMessages(saved.id, exchange);
    const newer = [createChatMessage("user", "Question"), createChatMessage("assistant", "Answer")];
    appendChatMessages(saved.id, newer);
    appendChatMessages(saved.id, exchange);
    expect(getLookup(saved.id)?.chatHistory).toEqual([...earlier.slice(2), ...exchange, ...newer]);
  });

  it("refuses a retry after deletion instead of recreating the scan", () => {
    const saved = createLookup(scanState).value;
    const exchange = [createChatMessage("assistant", "Answer")];
    appendChatMessages(saved.id, exchange);
    deleteLookup(saved.id);
    expect(appendChatMessages(saved.id, exchange)).toMatchObject({ ok: false, value: null });
    expect(getLookups()).toEqual([]);
  });

  it("refuses a cross-account auxiliary write if a lookup-change listener switches accounts", () => {
    const saved = createLookup(scanState).value;
    const unsubscribe = subscribeToLookupChanges(() => setActiveAccount("other-user"));
    try {
      expect(appendChatMessages(saved.id, [createChatMessage("assistant", "Private answer")]).ok).toBe(false);
      expect(localStorage.getItem(accountStorageKey(`deep-spec:chat:${saved.id}`))).toBeNull();
    } finally {
      unsubscribe();
    }
  });

  it("deletes only the original owner's chat and draft if a listener switches accounts", () => {
    const id = "same-scan";
    for (const owner of ["other", "current"]) {
      setActiveAccount(owner);
      expect(createLookup(scanState, id).ok).toBe(true);
      expect(appendChatMessages(id, [createChatMessage("user", owner)]).ok).toBe(true);
      localStorage.setItem(inspectionDraftKey(id), owner);
    }
    const chatKey = accountStorageKey(`deep-spec:chat:${id}`);
    const draftKey = inspectionDraftKey(id);
    const unsubscribe = subscribeToLookupChanges(() => setActiveAccount("other"));
    try {
      expect(deleteLookup(id).ok).toBe(true);
    } finally {
      unsubscribe();
    }
    expect(localStorage.getItem(chatKey)).toBeNull();
    expect(localStorage.getItem(draftKey)).toBeNull();
    expect(localStorage.getItem(accountStorageKey(`deep-spec:chat:${id}`))).toContain("other");
    expect(localStorage.getItem(inspectionDraftKey(id))).toBe("other");
  });

  it("reports left-over chat when storage rejects removal but still clears the inspection draft", () => {
    const { id } = createLookup(scanState).value;
    appendChatMessages(id, [createChatMessage("user", "Question")]);
    localStorage.setItem(inspectionDraftKey(id), "draft");
    const remove = Storage.prototype.removeItem;
    const chatKey = accountStorageKey(`deep-spec:chat:${id}`);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, key) {
      if (key === chatKey) throw new DOMException("Storage blocked", "SecurityError");
      remove.call(this, key);
    });
    expect(deleteLookup(id)).toMatchObject({ ok: false, value: true, message: expect.stringContaining("chat") });
    expect(getLookup(id)).toBeNull();
    expect(localStorage.getItem(chatKey)).not.toBeNull();
    expect(localStorage.getItem(inspectionDraftKey(id))).toBeNull();
  });

  it.each(["false", "true"])("preserves the 50-scan limit without discarding evidence with obsolete guest flag %s", (flag) => {
    vi.stubEnv("VITE_DEEPSPEC_GUEST_PREVIEW", flag);
    const first = createLookup(scanState).value;
    updateLookup(first.id, { notes: "Unsynced bench notes" });
    appendChatMessages(first.id, [createChatMessage("user", "Keep the first scan's chat")]);
    for (let index = 1; index < MAX_SAVED_LOOKUPS; index += 1) expect(createLookup(scanState).ok).toBe(true);
    const before = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    expect(createLookup(scanState)).toMatchObject({ ok: false, message: expect.stringContaining("50") });
    expect(saveExistingLookup({ ...first, id: "new-cloud-copy" }).ok).toBe(false);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(before);
    expect(getLookup(first.id)).toMatchObject({ notes: "Unsynced bench notes", chatHistory: [expect.objectContaining({ content: "Keep the first scan's chat" })] });
    expect(updateLookup(first.id, { notes: "Updated at capacity" }).ok).toBe(true);
    expect(deleteLookup(getLookups()[0].id).ok).toBe(true);
    expect(createLookup(scanState).ok).toBe(true);
    expect(getLookups()).toHaveLength(MAX_SAVED_LOOKUPS);
    expect(getLookup(first.id)?.notes).toBe("Updated at capacity");
  });

  it("persists human inspection without changing AI or training labels", () => {
    const lookup = createLookup(scanState).value;
    expect(lookup.inspection).toBeUndefined();
    const saved = saveLookupInspection(lookup.id, {
      ...emptyPartInspection, inspectorName: "Pat", confirmedPartName: "Starter motor",
      identityEvidence: "Matched the stamped number to the catalog", visibleCondition: "no_visible_damage",
    });
    expect(saved.ok).toBe(true);
    const reopened = getLookup(lookup.id)!;
    expect(reopened.inspection?.confirmedPartName).toBe("Starter motor");
    expect(reopened.inspection?.functionalStatus).toBe("not_tested");
    expect(reopened.result?.partName).toBe("Alternator");
    expect(reopened.trainingLabel).toBe(lookup.trainingLabel);
    expect(reopened.trainingStatus).toBe("raw_unreviewed");
    updateLookup(lookup.id, { notes: "Keep inspection" });
    expect(getLookup(lookup.id)?.inspection).toEqual(reopened.inspection);
  });

  it("rejects unsupported functional claims and preserves the prior record on storage failure", () => {
    const lookup = createLookup(scanState).value;
    expect(saveLookupInspection(lookup.id, { ...emptyPartInspection, inspectorName: "Pat", functionalStatus: "passed" }).ok).toBe(false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("quota", "QuotaExceededError"); });
    const saved = saveLookupInspection(lookup.id, { ...emptyPartInspection, inspectorName: "Pat" });
    expect(saved.ok).toBe(false);
    expect(saved.value?.inspection).toBeUndefined();
    expect(getLookup(lookup.id)?.inspection).toBeUndefined();
  });

  it("saves an existing scan id once without discarding newer local changes", () => {
    const original = createLookup(scanState).value;
    updateLookup(original.id, { notes: "Newer local note" });
    const saved = saveExistingLookup(original);
    expect(saved.ok).toBe(true);
    expect(getLookups()).toHaveLength(1);
    expect(getLookup(original.id)?.notes).toBe("Newer local note");
  });

  it("keeps existing human feedback when saving a cloud retry result", () => {
    const original = createLookup(scanState).value;
    updateLookup(original.id, { correction: "Starter motor", rating: "down", notes: "Keep technician note" });
    const saved = saveExistingLookup(original, { ...scanState, provenance: { ...original.provenance, analysisSource: "manual_retry" } });
    expect(saved.ok).toBe(true);
    expect(saved.value).toMatchObject({
      correction: "Starter motor", rating: "down", notes: "Keep technician note",
      trainingLabel: "Starter motor", trainingStatus: "user_corrected",
      provenance: { analysisSource: "manual_retry" },
    });
  });

  it("reports storage failure when saving a cloud copy", () => {
    const original = createLookup(scanState).value;
    localStorage.clear();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("quota", "QuotaExceededError"); });
    expect(saveExistingLookup(original).ok).toBe(false);
    expect(getLookup(original.id)).toBeNull();
  });

  it("deletes a saved lookup", () => {
    const lookup = createLookup(scanState).value;

    expect(deleteLookup(lookup.id).ok).toBe(true);
    expect(getLookups()).toEqual([]);
  });

  it("ignores corrupt localStorage data", () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), "{bad json");

    expect(getLookups()).toEqual([]);
  });

  it.each(["malformed", "empty-string", "non-array", "mixed-invalid", "transient-read"])("preserves unreadable device records during every mutation: %s", (mode) => {
    const original = createLookup(scanState).value;
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const raw = mode === "malformed" ? "{bad json"
      : mode === "empty-string" ? ""
      : mode === "non-array" ? JSON.stringify({ records: [original] })
      : mode === "mixed-invalid" ? JSON.stringify([original, { id: "recoverable-record", notes: "Keep these notes" }])
      : JSON.stringify([original]);
    const mutations = [
      () => createLookup(scanState),
      () => saveExistingLookup(original),
      () => saveLookupInspection(original.id, { ...emptyPartInspection, inspectorName: "Sam" }, original),
      () => updateLookup(original.id, { notes: "New notes" }),
      () => updateLookupResult(original.id, scanState.result!),
      () => recordLookupAnalysisFailure(original.id, { attemptId: "failed-attempt", attemptedAt: original.createdAt, errorCode: "network", errorMessage: "Offline" }, original),
      () => appendChatMessages(original.id, [createChatMessage("user", "Check this part")]),
      () => deleteLookup(original.id),
      () => ({ ok: recordCloudSaveAttempt(original.id, { attemptId: "receipt", attemptedAt: original.createdAt, status: "acknowledged", scope: "scan" }) }),
    ];
    for (const mutate of mutations) {
      vi.restoreAllMocks();
      localStorage.setItem(key, raw);
      const originalRead = Storage.prototype.getItem;
      let failed = false;
      if (mode === "transient-read") vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, name: string) {
        if (name === key && !failed) { failed = true; throw new Error("temporary read failure"); }
        return originalRead.call(this, name);
      });
      const write = vi.spyOn(Storage.prototype, "setItem");
      const remove = vi.spyOn(Storage.prototype, "removeItem");
      const result = mutate();
      expect(result.ok).toBe(false);
      if ("message" in result) expect(result.message).toMatch(/read|recover/i);
      expect(write).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(localStorage.getItem(key)).toBe(raw);
    }
  });

  it("distinguishes unreadable history from an empty history and recovers after a temporary read failure", () => {
    expect(readLookups()).toEqual({ ok: true, value: [] });
    const original = createLookup(scanState).value;
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const raw = localStorage.getItem(key);
    vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => { throw new Error("temporary read failure"); });
    expect(readLookups()).toMatchObject({ ok: false, value: [], message: expect.stringContaining("keep this browser data") });
    expect(localStorage.getItem(key)).toBe(raw);
    expect(updateLookup(original.id, { notes: "Recovered safely" }).ok).toBe(true);
    expect(readLookups()).toMatchObject({ ok: true, value: [expect.objectContaining({ id: original.id, notes: "Recovered safely" })] });
  });

  it("returns a clean error when device storage is full", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });

    const result = createLookup(scanState);

    expect(result.ok).toBe(false);
    expect(result.message).toContain("storage is full");
    expect(result.value.result?.partName).toBe("Alternator");
  });
});


describe("owner-confirmed legacy scan recovery", () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); setActiveAccount("legacy-owner"); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  function seedLegacy() {
    const record = createLookup(scanState).value;
    localStorage.removeItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    const raw = JSON.stringify([{ ...record, cloudRevision: 8, jobId: "old-job", orgId: "old-org" }]);
    localStorage.setItem(LOOKUPS_STORAGE_KEY, raw);
    return { record, raw };
  }

  it("detects legacy scans without reading them into any account history", () => {
    const { raw } = seedLegacy();
    expect(detectLegacyScans()).toMatchObject({ ok: true, value: { count: 1, importable: true } });
    expect(getLookups()).toEqual([]);
    setActiveAccount("other-owner");
    expect(getLookups()).toEqual([]);
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
  });

  it("cancellation preserves both histories", () => {
    const { raw } = seedLegacy();
    const recovery = detectLegacyScans().value!;
    expect(importLegacyScans(recovery, false).ok).toBe(false);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBeNull();
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
  });

  it.each(["false", "true"])("imports owner-confirmed legacy scans without changing source bytes with obsolete guest flag %s", (flag) => {
    vi.stubEnv("VITE_DEEPSPEC_GUEST_PREVIEW", flag);
    const { record, raw } = seedLegacy();
    const chat = JSON.stringify([createChatMessage("user", "My old question")]);
    localStorage.setItem(`deep-spec:chat:${record.id}`, chat);
    const existing = createLookup(scanState).value;
    const recovery = detectLegacyScans().value!;
    expect(importLegacyScans(recovery, true)).toMatchObject({ ok: true, value: [{
      id: `recovered-legacy:${record.id}`, cloudRevision: undefined, cloudSave: undefined,
      jobId: undefined, orgId: undefined, chatHistory: [{ content: "My old question" }],
    }] });
    expect(getLookups()).toHaveLength(2);
    expect(getLookup(existing.id)).not.toBeNull();
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
    expect(localStorage.getItem(`deep-spec:chat:${record.id}`)).toBe(chat);
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    expect(getLookups()).toHaveLength(2);
    setActiveAccount("another-owner");
    expect(getLookups()).toEqual([]);
  });

  it.each(['{unfinished', '{}', '[null]', '[{"id":"bad"}]'])("retains corrupt legacy data %s", (raw) => {
    localStorage.setItem(LOOKUPS_STORAGE_KEY, raw);
    const recovery = detectLegacyScans().value!;
    expect(recovery.importable).toBe(false);
    expect(recovery.raw).toBe(raw);
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    expect(getLookups()).toEqual([]);
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
  });

  it("rejects corrupt separate chat without a partial import", () => {
    const { record } = seedLegacy();
    localStorage.setItem(`deep-spec:chat:${record.id}`, '{broken');
    const recovery = detectLegacyScans().value!;
    expect(recovery.chats[record.id]).toBe('{broken');
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    expect(getLookups()).toEqual([]);
  });

  it("rejects ownership confirmation captured before switching accounts, even after switching back", () => {
    seedLegacy();
    const recovery = detectLegacyScans().value!;
    setActiveAccount("another-owner");
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    setActiveAccount("legacy-owner");
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    expect(getLookups()).toEqual([]);
  });

  it("requires renewed confirmation if legacy bytes change", () => {
    const { raw } = seedLegacy();
    const recovery = detectLegacyScans().value!;
    localStorage.setItem(LOOKUPS_STORAGE_KEY, raw + ' ');
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    expect(getLookups()).toEqual([]);
  });

  it("keeps all source bytes when the destination write fails", () => {
    const { raw } = seedLegacy();
    const recovery = detectLegacyScans().value!;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Full", "QuotaExceededError"); });
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
    expect(getLookups()).toEqual([]);
  });

  it("does not overwrite an unreadable destination or evict scans at the device cap", () => {
    const { raw } = seedLegacy();
    const recovery = detectLegacyScans().value!;
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    localStorage.setItem(key, '{broken');
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    expect(localStorage.getItem(key)).toBe('{broken');
    localStorage.setItem(key, JSON.stringify(Array.from({ length: MAX_SAVED_LOOKUPS }, (_, i) => ({ ...JSON.parse(raw)[0], id: `existing-${i}` }))));
    expect(importLegacyScans(recovery, true).ok).toBe(false);
    expect(getLookups()).toHaveLength(MAX_SAVED_LOOKUPS);
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
  });
});
