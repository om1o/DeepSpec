import { accountStorageKey, setActiveAccount, withAccountRouteState } from "../lib/accountScope";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { StrictMode } from "react";
import { afterEach, vi } from "vitest";
import Result from "./Result";
import Chat from "./Chat";
import * as aiService from "../services/aiService";
import * as reportService from "../services/report";
import * as cloudSync from "../services/cloudSync";
import { getLookup, getLookups, LOOKUPS_STORAGE_KEY, updateLookup } from "../services/storage";
import { emptyPartInspection } from "../lib/partInspection";
import { confirmVehicleContextField } from "../lib/vehicleContext";
import { PROFESSIONAL_SAFETY_ACTION } from "../lib/safetyGuidance";
import type { Lookup, ScanAnalysisState } from "../types";

const cloudHistoryMocks = vi.hoisted(() => ({
  readCloudLookup: vi.fn(),
}));
const requestedCaptureMocks = vi.hoisted(() => ({ prepare: vi.fn() }));
const requestedHistoryMocks = vi.hoisted(() => ({ read: vi.fn() }));
const areaMocks = vi.hoisted(() => ({ prepare: vi.fn() }));
const segmentationMocks = vi.hoisted(() => ({ isolateSceneObjects: vi.fn() }));
vi.mock("../lib/promptableSegmentation", async (original) => ({
  ...(await original<typeof import("../lib/promptableSegmentation")>()),
  isolateSceneObjects: segmentationMocks.isolateSceneObjects,
}));
vi.mock("../services/observationAreaEvidence", () => ({ prepareObservationAreaBinding: areaMocks.prepare, verifyObservationAreaBinding: vi.fn(), assertObservationAreaGuardCurrent: vi.fn() }));
vi.mock("../services/observationAreaStore", () => ({ readObservationAreas: async () => [], subscribeObservationAreas: () => () => {}, readObservationAreaDraft: async () => ({ ok: true, raw: null, draft: null, message: "" }), writeObservationAreaDraft: vi.fn(), commitObservationAreaDraft: vi.fn() }));
vi.mock("../services/requestedEvidenceHistory", () => ({ readRequestedEvidenceHistory: requestedHistoryMocks.read }));
vi.mock("../services/requestedEvidenceCapture", async (original) => ({ ...await original<typeof import("../services/requestedEvidenceCapture")>(), prepareRequestedEvidenceCapture: requestedCaptureMocks.prepare }));

vi.mock("../services/cloudHistory", () => ({
  readCloudLookup: cloudHistoryMocks.readCloudLookup,
}));

const frame = {
  imageBase64: "data:image/jpeg;base64,test-image",
  capturedAt: "2026-05-16T00:00:00.000Z",
};

const successfulScan: ScanAnalysisState = {
  frame,
  analyzedAt: "2026-05-16T00:00:05.000Z",
  provenance: {
    analysisSource: "ai_detection",
    captureMode: "camera",
    savedAt: "2026-05-16T00:00:05.000Z",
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
        reason: "Also an engine-bay electrical part, but the pulley and housing favor alternator.",
      },
    ],
    whatItDoes: "It charges the battery while the engine runs.",
    visibleObservations: ["Belt-driven metal housing is visible."],
    evidenceRegions: [
      {
        label: "Pulley and housing",
        observation: "Belt-driven metal housing is visible in the scanned area.",
        regionLabel: "Scanned area",
      },
    ],
    concerns: [],
    safetyTriage: "can_help",
    isSafetyCritical: false,
    nextAction: "Take another photo of the label if you need more detail.",
    needsBetterPhoto: false,
    evidence: ["The pulley and vented housing match common alternator shapes."],
    sourceLinks: [
      {
        label: "Search this part",
        url: "https://www.google.com/search?q=Alternator%20car%20part",
        sourceType: "search",
      },
    ],
  },
};

describe("Result", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    cloudHistoryMocks.readCloudLookup.mockReset();
    cloudHistoryMocks.readCloudLookup.mockResolvedValue({ ok: true, value: null });
    requestedCaptureMocks.prepare.mockReset();
    requestedHistoryMocks.read.mockReset();
    requestedHistoryMocks.read.mockResolvedValue({ records: [], complete: true, scannedBuckets: 0 });
    areaMocks.prepare.mockReset();
    segmentationMocks.isolateSceneObjects.mockReset();
    segmentationMocks.isolateSceneObjects.mockResolvedValue([]);
    areaMocks.prepare.mockImplementation(async (lookup: Lookup, observationId: string, photoId: string) => {
      const photo = lookup.photos!.find((entry) => entry.id === photoId)!;
      const binding = { version: 1, observation: lookup.result!.conditionAssessment!.observations.find((entry) => entry.id === observationId)!, analysisSha256: "a".repeat(64), reference: { lookupId: lookup.id, photoId, photoLabel: photo.label, photoAddedAt: photo.capturedAt, scanSavedAt: lookup.createdAt, sha256: "b".repeat(64), width: 400, height: 300, observedOn: null, vehicleContext: null } };
      return { binding, image: photo.imageBase64, guard: { binding, mode: "current" } };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("shows legacy AI-supported fitment as unresolved even with a reviewed VIN", async () => {
    const user = userEvent.setup();
    const vehicleContext = confirmVehicleContextField({ vin: "1HGCM82633A004352", buildDetails: "LX, 2WD" }, "vin", true);
    renderResult({ ...successfulScan, vehicleContext, result: { ...successfulScan.result!, fitmentConfidence: "supported" } });
    await openToolsTab(user, "Fitment");
    expect(within(screen.getByRole("region", { name: "Replacement fitment" })).getByText("Catalog verification needed.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Replacement fitment" })).toHaveTextContent("photo label, or AI answer alone does not verify fitment");
  });

  it("offers an official VIN recall check without treating the scan as recall clearance", async () => {
    const user = userEvent.setup();
    renderResult(successfulScan);
    await openToolsTab(user, "Fitment");
    const panel = screen.getByRole("region", { name: "Safety recalls" });
    expect(within(panel).getByRole("link", { name: /Check this vehicle's VIN at NHTSA/ })).toHaveAttribute("href", "https://www.nhtsa.gov/recalls");
    expect(panel).toHaveTextContent("A model-wide campaign may not apply to this vehicle");
    expect(within(panel).queryByRole("button", { name: "Search model-wide recalls" })).not.toBeInTheDocument();
  });

  it("rejects a previous account's result retained in browser history", () => {
    const oldState = withAccountRouteState(successfulScan);
    setActiveAccount("other-user");
    render(<MemoryRouter initialEntries={[{ pathname: "/result/old", state: oldState }]}><Routes><Route path="/result/:id" element={<Result />} /></Routes></MemoryRouter>);
    expect(screen.queryByRole("heading", { name: "Alternator" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Automatic intake draft" })).not.toBeInTheDocument();
  });

  it("does not save a stale mounted result into a new account", async () => {
    const user = userEvent.setup();
    renderResult(successfulScan);
    setActiveAccount("other-user");
    await user.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(getLookups()).toEqual([]);
  });

  it.each(["bay", "detail"])("opens observation evidence %s separately without replacing first-photo part isolation", async (photoId) => {
    const local = makeLookup({
      focusBox: { x: 0.1, y: 0.15, width: 0.3, height: 0.4, confidence: 0.9 }, focusMode: "mask", isolatedImageBase64: "data:image/png;base64,cutout",
      photos: [{ ...frame, id: "bay", label: "overview" }, { ...frame, id: "detail", label: "close_up", imageBase64: "data:image/jpeg;base64,detail" }],
      result: { ...successfulScan.result!, conditionAssessment: {
        version: 1, observations: [{ id: "o1", text: "Brown material is visible.", photoIds: [photoId] }],
        possibleCauses: [], unknowns: ["Depth is unknown."],
      } },
    });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);
    const before = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    const user = userEvent.setup();
    await openToolsTab(user, "Inspection");
    await user.click(screen.getByRole("button", { name: /for observation o1/ }));
    const panel = screen.getByRole("region", { name: "Observation areas" });
    expect(await within(panel).findByRole("img", { name: `Original for observation o1, photo ${photoId}` })).toHaveAttribute("src", local.photos!.find((photo) => photo.id === photoId)!.imageBase64);
    await user.click(within(panel).getByRole("button", { name: "Original", exact: true }));
    expect(within(panel).getByRole("button", { name: "Original", exact: true })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByTestId("isolated-part-image")).toHaveAttribute("src", local.isolatedImageBase64);
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", local.photos![0].imageBase64);
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(before);
    expect(areaMocks.prepare).toHaveBeenLastCalledWith(expect.objectContaining({ id: local.id }), "o1", photoId, expect.any(Object), expect.any(AbortSignal));
  });

  it("replaces a legacy safety action and photo request with professional inspection guidance", async () => {
    const user = userEvent.setup();
    const safetyAction = "Do not drive until the brake mounting bracket has been checked. A qualified technician should inspect the apparent crack and mounting points before deciding whether the assembly can be reused.";
    const local = makeLookup({ result: { ...successfulScan.result!, partName: "Brake mounting bracket", isSafetyCritical: true,
      safetyTriage: "needs_professional", needsBetterPhoto: false, nextAction: safetyAction,
      conditionAssessment: {
        version: 1, observations: [{ id: "o1", text: "A crack-like line is visible.", photoIds: ["photo-1"] }],
        possibleCauses: [], unknowns: ["Depth is unknown."],
        nextEvidence: { kind: "photo", request: "Photograph the reverse side.", purpose: "Show the other end of the visible line." },
      },
    } });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);
    expect(screen.getByRole("region", { name: "Safety action" })).toHaveTextContent(PROFESSIONAL_SAFETY_ACTION);
    await user.click(screen.getByRole("tab", { name: "Sources", exact: true }));
    expect(screen.getByRole("region", { name: "Safety action" })).toHaveTextContent(PROFESSIONAL_SAFETY_ACTION);
    await openToolsTab(user, "Inspection");
    expect(screen.getByRole("region", { name: "Condition evidence" })).toHaveTextContent(PROFESSIONAL_SAFETY_ACTION);
    expect(screen.getByRole("region", { name: "Condition evidence" })).not.toHaveTextContent("Photograph the reverse side.");
    expect(screen.queryByRole("button", { name: "Collect requested photo" })).not.toBeInTheDocument();
  });

  it("previews the requested earlier photo as Original and opens a separate capture without AI", async () => {
    const user = userEvent.setup();
    const local = makeLookup({ focusMode: "mask", focusBox: { x: 0.1, y: 0.2, width: 0.4, height: 0.4, confidence: 0.9 }, isolatedImageBase64: "data:image/png;base64,cutout",
      photos: [{ ...frame, id: "bay", label: "overview" }, { ...frame, id: "detail", label: "close_up", imageBase64: "data:image/jpeg;base64,detail" }],
      result: requestedResult("detail"),
    });
    const prepared = { version: 2, lookupId: "new-requested-scan", comparisonId: "new-comparison", earlier: { lookupId: local.id, photoId: "detail" }, requestedEvidence: { kind: "photo", request: "Photograph the reverse side.", purpose: "Show the far side of the mounting edge." }, analysisSha256: "a".repeat(64) };
    requestedCaptureMocks.prepare.mockResolvedValue(prepared);
    const identify = vi.spyOn(aiService, "identifyCapturedFrame");
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult(null, `/result/${local.id}`);
    const before = localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY));
    screen.getByTestId("result-photo-canvas").scrollIntoView = vi.fn();
    await openToolsTab(user, "Inspection");
    await user.click(screen.getByRole("button", { name: "Collect requested photo" }));
    await user.click(screen.getByRole("button", { name: "View selected source image" }));
    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    expect(screen.getByRole("button", { name: "Original", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", local.photos![1].imageBase64);
    expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
    await openToolsTab(user, "Inspection");
    await user.click(screen.getByRole("button", { name: "Collect requested photo" }));
    await user.click(screen.getByRole("button", { name: "Start requested photo capture" }));
    expect(await screen.findByText("Requested capture scanner")).toBeInTheDocument();
    expect(requestedCaptureMocks.prepare).toHaveBeenCalledWith(expect.objectContaining({ id: local.id, photos: local.photos }), expect.objectContaining({ kind: "photo", photoIds: ["detail"] }), "detail", expect.any(Object), expect.any(AbortSignal));
    expect(identify).not.toHaveBeenCalled();
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(before);
  });

  it("keeps capture disabled for a result that is not saved on this device", async () => {
    const user = userEvent.setup();
    const local = makeLookup({ result: requestedResult("photo-1") });
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);
    await openToolsTab(user, "Inspection");
    expect(screen.getByRole("button", { name: "Collect requested photo" })).toBeDisabled();
    expect(requestedCaptureMocks.prepare).not.toHaveBeenCalled();
  });

  it("opens the existing human service section from a measurement request without invoking AI", async () => {
    const user = userEvent.setup();
    const result = requestedResult("photo-1"); result.conditionAssessment!.nextEvidence!.kind = "measurement";
    result.conditionAssessment!.nextEvidence!.request = "Measure the bracket thickness.";
    const local = makeLookup({ result });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    const identify = vi.spyOn(aiService, "identifyCapturedFrame");
    renderResult(null, `/result/${local.id}`);
    await openToolsTab(user, "Inspection");
    await user.click(screen.getByRole("button", { name: "Record requested measurement" }));
    expect(screen.getByText(/^Human service history/).closest("details")).toHaveAttribute("open");
    expect(identify).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Condition evidence" })).toHaveTextContent("Measure the bracket thickness.");
  });

  it("shows retained requested-photo history even when the original's current answer has no photo request", async () => {
    const user = userEvent.setup();
    const identify = vi.spyOn(aiService, "identifyCapturedFrame");
    const origin = makeLookup();
    const followup = makeLookup({ id: "followup-history", result: { ...successfulScan.result!, partName: "Follow-up mounting edge" } });
    const side = (source: Lookup) => ({ lookupId: source.id, photoId: "photo-1", photoLabel: "overview" as const, photoAddedAt: frame.capturedAt, scanSavedAt: source.createdAt, sha256: "a".repeat(64), width: 40, height: 30, observedOn: null, vehicleContext: null });
    const receipt: import("../types/inspectionComparison").RequestedInspectionComparison = {
      version: 2, id: "11111111-1111-4111-8111-111111111111", lookupId: followup.id, recordedAt: "2026-11-05T14:00:00.000Z", subject: "Mounting edge",
      earlier: side(origin), current: side(followup), requestedEvidence: { version: 1, kind: "photo", request: "Earlier request: photograph the hidden edge.", purpose: "Show the obscured attachment.", photoIds: ["photo-1"] }, analysisSha256: "b".repeat(64),
      relationship: { sameVehicle: false, component: "unconfirmed", basis: "" }, conditions: { angle: "unknown", lighting: "unknown", surfaceNotes: "" }, observation: { outcome: "not_reviewed", notes: "" }, alignment: { rotation: 0, scale: 1, offsetX: 0, offsetY: 0 },
    };
    requestedHistoryMocks.read.mockResolvedValue({ records: [receipt], complete: true, scannedBuckets: 1 });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([origin, followup]));
    renderResult(null, `/result/${origin.id}`);
    expect(requestedHistoryMocks.read).not.toHaveBeenCalled();
    await openToolsTab(user, "Inspection");
    const details = screen.getByText("Requested-photo follow-ups", { selector: "summary" }).closest("details")!;
    details.open = true; fireEvent(details, new Event("toggle"));
    expect(await screen.findByText(receipt.requestedEvidence.request)).toBeInTheDocument();
    expect(requestedHistoryMocks.read).toHaveBeenCalledWith(origin.id, expect.any(Object));
    expect(screen.getByText(/Collecting photos does not mean this request was resolved/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open follow-up" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Follow-up mounting edge" })).toBeInTheDocument();
    expect(identify).not.toHaveBeenCalled();
  });

  it("disables requested capture throughout an active retry", async () => {
    const user = userEvent.setup();
    const local = makeLookup({ result: requestedResult("photo-1"), errorCode: "network", errorMessage: "Network error" });
    let finish!: (result: NonNullable<Lookup["result"]>) => void;
    vi.spyOn(aiService, "identifyCapturedFrame").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult(null, `/result/${local.id}`);
    await openToolsTab(user, "Inspection");
    expect(screen.getByRole("button", { name: "Collect requested photo" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await openToolsTab(user, "Inspection");
    expect(screen.getByRole("button", { name: "Collect requested photo" })).toBeDisabled();
    expect(requestedCaptureMocks.prepare).not.toHaveBeenCalled();
    await act(async () => { finish(requestedResult("photo-1")); });
    expect(screen.getByRole("button", { name: "Collect requested photo" })).toBeEnabled();
  });

  it("keeps capture disabled after feedback saving fails", async () => {
    const user = userEvent.setup();
    const local = makeLookup({ result: requestedResult("photo-1") });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult(null, `/result/${local.id}`);
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY), write = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      write.call(this, name, value);
    });
    await openToolsTab(user, "Feedback");
    await user.click(screen.getByRole("button", { name: "Why or why not" }));
    await user.click(screen.getByRole("tab", { name: "Inspection", exact: true }));
    expect(screen.getByRole("button", { name: "Collect requested photo" })).toBeDisabled();
    expect(requestedCaptureMocks.prepare).not.toHaveBeenCalled();
  });

  it.each(["bay", "detail"])("opens photo-review disagreement %s as an untouched original without a condition assessment", async (photoId) => {
    const user = userEvent.setup();
    const local = makeLookup({
      focusBox: { x: 0.1, y: 0.15, width: 0.3, height: 0.4, confidence: 0.9 }, focusMode: "mask", isolatedImageBase64: "data:image/png;base64,cutout",
      photos: [{ ...frame, id: "bay", label: "overview" }, { ...frame, id: "detail", label: "close_up", imageBase64: "data:image/jpeg;base64,detail" }],
      result: { ...successfulScan.result!, photoReview: {
        version: 1, photos: [{ photoId: "bay", status: "observations_returned", summary: "A dark edge is visible." }, { photoId: "detail", status: "limited_view", summary: "Glare obscures that edge." }],
        disagreements: [{ id: "d1", photoIds: ["bay", "detail"], description: "The views do not establish whether the dark edge is a gap.", nextEvidence: { request: "Photograph the edge in diffuse light.", purpose: "Distinguish glare from an opening." } }],
      } },
    });
    const identify = vi.spyOn(aiService, "identifyCapturedFrame");
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);
    const canvas = screen.getByTestId("result-photo-canvas");
    canvas.scrollIntoView = vi.fn();
    await openToolsTab(user, "Inspection");
    await user.click(screen.getByRole("button", { name: `View Photo ${photoId === "bay" ? "1 — Overview" : "2 — Close-up"} for disagreement d1` }));
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", local.photos!.find((photo) => photo.id === photoId)!.imageBase64);
    expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
    expect(canvas).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    expect(screen.getByRole("button", { name: "Original", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(identify).not.toHaveBeenCalled();
    expect(getLookup(local.id)?.result?.photoReview).toEqual(local.result!.photoReview);
  });

  it("persists a corrected area on an existing device scan and clears its stale cutout", async () => {
    const user = userEvent.setup();
    const local = makeLookup({
      focusBox: { x: 0.1, y: 0.15, width: 0.3, height: 0.4, confidence: 0.9 },
      focusMode: "mask",
      isolatedImageBase64: "data:image/png;base64,old-cutout",
      photos: [{ ...frame, id: "overview-photo", label: "overview" }],
      notes: "Keep these receiving notes",
      correction: "Technician label",
    });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);

    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    await user.click(screen.getByRole("button", { name: "Correct area" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "25" } });
    await user.click(screen.getByRole("button", { name: "Apply area" }));

    const persisted = JSON.parse(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))!);
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      id: local.id,
      focusBox: { ...local.focusBox, x: 0.25, confidence: 0 },
      focusMode: "crop",
      isolatedImageBase64: "",
      photos: local.photos,
      notes: local.notes,
      correction: local.correction,
      result: local.result,
    });
    expect(screen.getByTestId("result-focus-frame")).toHaveAttribute("data-focus-mode", "crop");
    expect(screen.getByText("Selection saved on this device. Cloud sync is off.")).toBeInTheDocument();
  });

  it("shows a first-photo issue pointer only on that photo when browsing a saved group", async () => {
    const user = userEvent.setup();
    const issue = "Rust is visible along the lower left edge.";
    const detailImage = "data:image/jpeg;base64,ZGV0YWls";
    const local = makeLookup({
      photos: [{ ...frame, id: "overview-photo", label: "overview" },
        { ...frame, id: "detail-photo", label: "close_up", imageBase64: detailImage }],
      result: { ...successfulScan.result!, visibleObservations: [issue],
        evidenceRegions: [{ label: "Rusted edge", observation: issue, regionLabel: "lower left" }] },
    });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);

    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", frame.imageBase64);
    expect(screen.queryByTestId("issue-callout")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    await user.click(screen.getByRole("button", { name: "Areas", exact: true }));
    expect(screen.getByTestId("issue-callout")).toHaveTextContent(issue);
    await user.click(screen.getByRole("button", { name: "2. Close-up" }));
    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", detailImage);
    expect(screen.getByTestId("result-focus-frame")).toHaveAttribute("data-focus-mode", "full_frame");
    expect(screen.queryByTestId("issue-callout")).not.toBeInTheDocument();
    expect(screen.queryByTestId("focused-part-window")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    expect(screen.getByRole("button", { name: "Original", exact: true })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "1. Overview" }));
    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", frame.imageBase64);
    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    await user.click(screen.getByRole("button", { name: "Areas", exact: true }));
    expect(screen.getByTestId("issue-callout")).toHaveTextContent(issue);
    expect(getLookup(local.id)?.result?.evidenceRegions).toEqual(local.result?.evidenceRegions);
  });

  it("rejects an open area editor after another tab replaces the saved component", async () => {
    const user = userEvent.setup();
    const box = { x: 0.1, y: 0.15, width: 0.3, height: 0.4, confidence: 0.9 };
    const local = makeLookup({ focusBox: box, focusMode: "crop", isolatedObjects: [
      { name: "Alternator", category: "electrical", primary: true, focusBox: box, focusMode: "crop", isolatedImageBase64: "" },
      { name: "Bracket", category: "engine", primary: false, focusBox: { ...box, x: 0.55 }, focusMode: "crop", isolatedImageBase64: "" },
    ] });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    const sync = vi.spyOn(cloudSync, "syncLookupToCloud");
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);
    await user.click(screen.getByRole("button", { name: "Select Bracket" }));
    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    await user.click(screen.getByRole("button", { name: "Correct area" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "35" } });
    const newer = { ...local, isolatedObjects: [local.isolatedObjects![0], { ...local.isolatedObjects![1], name: "Reservoir", focusBox: { ...box, x: 0.4 } }] };
    const newerRaw = JSON.stringify([newer]);
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), newerRaw);
    await user.click(screen.getByRole("button", { name: "Apply area" }));
    expect(screen.getByText(/changed while you were editing/)).toBeInTheDocument();
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBe(newerRaw);
    expect(sync).not.toHaveBeenCalled();
  });

  it("does not recreate a device scan removed while its area editor was open", async () => {
    const local = makeLookup({ focusBox: { x: 0.1, y: 0.1, width: 0.3, height: 0.4, confidence: 0 }, focusMode: "crop" });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);
    await userEvent.click(screen.getByRole("button", { name: "Photo view options" }));
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), "[]");
    await userEvent.click(screen.getByRole("button", { name: "Apply area" }));
    expect(screen.getByText(/removed while you were editing/)).toBeInTheDocument();
    expect(getLookups()).toHaveLength(0);
  });

  it("applies an open unsaved editor to the same scan after Save without duplicating it", async () => {
    renderResult({ ...successfulScan, focusBox: { x: 0.1, y: 0.1, width: 0.3, height: 0.4, confidence: 0 }, focusMode: "crop" });
    await userEvent.click(screen.getByRole("button", { name: "Photo view options" }));
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "30" } });
    await userEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(getLookups()).toHaveLength(1);
    const id = getLookups()[0].id;
    await userEvent.click(screen.getByRole("button", { name: "Apply area" }));
    expect(getLookups()).toHaveLength(1);
    expect(getLookups()[0]).toMatchObject({ id, focusBox: { x: 0.3 }, frame: successfulScan.frame });
  });

  it("keeps the latest correction retry when an earlier cloud save finishes", async () => {
    const user = userEvent.setup();
    const local = makeLookup({
      focusBox: { x: 0.1, y: 0.15, width: 0.3, height: 0.4, confidence: 0.9 },
      focusMode: "crop",
    });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    vi.spyOn(cloudSync, "getCloudSyncStatus").mockReturnValue({ ...cloudSync.getCloudSyncStatus(), configured: true });
    let finishFirst!: (result: cloudSync.CloudSyncResult) => void;
    const firstSave = new Promise<cloudSync.CloudSyncResult>((resolve) => { finishFirst = resolve; });
    const sync = vi.spyOn(cloudSync, "syncLookupToCloud")
      .mockImplementationOnce(() => firstSave)
      .mockResolvedValueOnce({ ok: false, message: "Another cloud save is still running. Retry once it finishes." })
      .mockResolvedValueOnce({ ok: true, message: "Selection synced." });
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);

    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    await user.click(screen.getByRole("button", { name: "Correct area" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "20" } });
    await user.click(screen.getByRole("button", { name: "Apply area" }));
    expect(sync).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Photo view options" }));
    await user.click(screen.getByRole("button", { name: "Correct area" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "40" } });
    await user.click(screen.getByRole("button", { name: "Apply area" }));
    expect(await screen.findByRole("button", { name: "Retry cloud selection save" })).toBeInTheDocument();
    expect(getLookup(local.id)?.focusBox?.x).toBe(0.4);

    await act(async () => { finishFirst({ ok: true, message: "First selection synced." }); });
    expect(screen.getByRole("button", { name: "Retry cloud selection save" })).toBeInTheDocument();
    expect(screen.getByText(/Another cloud save is still running/)).toBeInTheDocument();
    expect(screen.queryByText("Selection saved to cloud.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry cloud selection save" }));
    expect(await screen.findByText("Selection saved to cloud.")).toBeInTheDocument();
    expect(sync).toHaveBeenCalledTimes(3);
    expect(sync.mock.calls[2][0].focusBox?.x).toBe(0.4);
    expect(screen.queryByRole("button", { name: "Retry cloud selection save" })).not.toBeInTheDocument();
  });

  it("opens a cloud-only inspection and saves edits under the original scan id", async () => {
    const user = userEvent.setup();
    const cloudLookup = makeLookup({
      frame: { ...frame, imageBase64: "https://example.com/signed-image.jpg" },
      inspection: { ...emptyPartInspection, inspectorName: "Original inspector", inspectedAt: "2026-09-19T12:00:00Z" },
    });
    renderResult({ ...successfulScan, savedLookup: cloudLookup }, `/result/${cloudLookup.id}`);
    await openToolsTab(user, "Inspection");
    await user.click(screen.getByText("Human inspection — saved"));
    expect(screen.getByLabelText("Inspector name (self-reported)")).toHaveValue("Original inspector");
    await user.clear(screen.getByLabelText("Inspector name (self-reported)"));
    await user.paste("New inspector");
    await user.click(screen.getByText("Save inspection", { selector: "button" }));
    expect(getLookup(cloudLookup.id)?.inspection?.inspectorName).toBe("New inspector");
    expect(getLookup(cloudLookup.id)?.frame.imageBase64).toBe("https://example.com/signed-image.jpg");
  });

  it.each([
    ["https://example.test/part.jpg?token=expired", "https://example.test/part.jpg?token=fresh", "https://example.test/part.jpg?token=fresh"],
    [frame.imageBase64, "https://example.test/part.jpg?token=fresh", frame.imageBase64],
    ["https://example.test/cached.jpg", "/brand/deepspec-logo.webp", "https://example.test/cached.jpg"],
  ])("preserves the available photo and local inspection after a device edit (%s / %s)", async (localImage, cloudImage, expectedImage) => {
    const user = userEvent.setup();
    const local = makeLookup({
      frame: { ...frame, imageBase64: localImage },
      inspection: { ...emptyPartInspection, inspectorName: "Local inspector", inspectedAt: "2026-09-20T12:00:00.000Z" },
      notes: "Keep receiving notes",
    });
    const cloudLookup = makeLookup({
      frame: { imageBase64: cloudImage, capturedAt: "2026-09-19T12:00:00.000Z" },
      inspection: { ...emptyPartInspection, inspectorName: "Old inspector", inspectedAt: "2026-09-19T12:00:00.000Z" },
    });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult({ ...successfulScan, savedLookup: cloudLookup }, `/result/${local.id}`);
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", expectedImage);
    await openToolsTab(user, "Feedback");
    await user.click(screen.getByRole("button", { name: "Yes", exact: true }));
    await user.click(screen.getByRole("tab", { name: "Inspection", exact: true }));
    await user.click(screen.getByText("Human inspection — saved"));
    expect(screen.getByLabelText("Inspector name (self-reported)")).toHaveValue("Local inspector");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", expectedImage);
    expect(getLookup(local.id)).toMatchObject({
      frame: local.frame, notes: local.notes, inspection: local.inspection, rating: "up",
    });
  });

  it("saves a cloud scan without duplicating its identity or losing its inspection", async () => {
    const user = userEvent.setup();
    const cloudLookup = makeLookup({
      inspection: { ...emptyPartInspection, inspectorName: "Pat", inspectedAt: "2026-09-19T12:00:00.000Z" },
      notes: "Keep original notes",
    });
    renderResult({ ...successfulScan, savedLookup: cloudLookup }, `/result/${cloudLookup.id}`);
    await user.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(getLookups()).toHaveLength(1);
    expect(getLookup(cloudLookup.id)).toMatchObject({
      id: cloudLookup.id, inspection: cloudLookup.inspection, notes: "Keep original notes",
    });
  });

  it("automatically prepares an intake draft after saving without requiring inspection", async () => {
    const user = userEvent.setup();
    renderResult(successfulScan);
    await openToolsTab(user, "Feedback");
    expect(screen.queryByRole("region", { name: "Automatic intake draft" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Save", exact: true }));
    await openToolsTab(user, "Feedback");
    expect(screen.getByRole("region", { name: "Automatic intake draft" })).toHaveTextContent("AI suggestion — not verified");
    expect(screen.getByRole("region", { name: "Automatic intake draft" })).toHaveTextContent("Not tested");
    expect(screen.getByRole("region", { name: "Automatic intake draft" })).toHaveTextContent("Identity awaiting review");
    expect(getLookups()).toHaveLength(1);
    expect(getLookups()[0].inspection).toBeUndefined();
    expect(reportService.buildScanReport(getLookups()[0])).toContain("Automatic intake draft");
  });

  it.each(["initial", "retried"])("saves and reopens every photo and corrected object from an unsaved %s result", async (source) => {
    const user = userEvent.setup();
    const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.4, confidence: 0 };
    const scan: ScanAnalysisState = {
      ...successfulScan, focusBox: box, focusMode: "crop", isolatedImageBase64: "",
      photos: [{ ...frame, id: "overview-photo", label: "overview" },
        { ...frame, id: "detail-photo", label: "close_up", imageBase64: "data:image/jpeg;base64,ZGV0YWls" },
        { ...frame, id: "marking-photo", label: "marking", imageBase64: "data:image/jpeg;base64,bWFya2luZw==" }],
      isolatedObjects: [
        { name: "Bracket", category: "engine", primary: false, focusBox: { ...box, x: 0.5 }, isolatedImageBase64: "data:image/png;base64,YnJhY2tldA==", focusMode: "mask" },
        { name: "Alternator", category: "electrical", primary: true, focusBox: box, isolatedImageBase64: "", focusMode: "crop", correctedAt: "2026-11-05T01:00:00.000Z" },
      ],
    };
    const initialScan = source === "retried" ? { ...scan, result: undefined, errorCode: "network", errorMessage: "Network error" } : scan;
    vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue(successfulScan.result!);
    const mounted = render(<MemoryRouter initialEntries={[{ pathname: "/result", state: withAccountRouteState(initialScan) }]}>
      <Routes><Route path="/result" element={<Result />} /></Routes>
    </MemoryRouter>);
    expect(getLookups()).toHaveLength(0);
    if (source === "retried") {
      await user.click(screen.getByRole("button", { name: "Try again" }));
      await screen.findByRole("heading", { level: 1, name: "Alternator" });
      expect(screen.queryByText("Network error")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Select Bracket" })).toBeInTheDocument();
    }
    await user.click(screen.getByRole("button", { name: "Save", exact: true }));

    const saved = getLookups()[0];
    expect(getLookups()).toHaveLength(1);
    expect(saved).toMatchObject({ frame: scan.frame, photos: scan.photos, isolatedObjects: scan.isolatedObjects,
      focusBox: box, focusMode: "crop", isolatedImageBase64: "" });
    expect(saved.errorCode).toBeUndefined();
    expect(saved.errorMessage).toBeUndefined();
    mounted.unmount();
    renderResult(null, `/result/${saved.id}`);
    expect(screen.getByRole("button", { name: "Select Bracket" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select Alternator" })).toBeInTheDocument();
    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", frame.imageBase64);
    await user.click(screen.getByRole("button", { name: "3. Label or marking" }));
    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", scan.photos![2].imageBase64);
    expect(getLookup(saved.id)?.isolatedObjects).toEqual(scan.isolatedObjects);
  });

  it("does not project a late retry result onto a replacement original photo", async () => {
    const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.4, confidence: 0 };
    const failed: ScanAnalysisState = { frame, focusBox: box, focusMode: "crop",
      errorCode: "network", errorMessage: "First photo could not be analyzed." };
    const replacement: ScanAnalysisState = { frame: { imageBase64: "data:image/jpeg;base64,bmV3LXBob3Rv", capturedAt: "2026-11-05T02:00:00Z" },
      errorCode: "network", errorMessage: "Replacement photo is not analyzed." };
    let finish!: (result: NonNullable<ScanAnalysisState["result"]>) => void;
    vi.spyOn(aiService, "identifyCapturedFrame").mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    render(<MemoryRouter initialEntries={[{ pathname: "/result", state: withAccountRouteState(failed) }]}>
      <Link to="/result" state={withAccountRouteState(replacement)}>Replace original photo</Link>
      <Routes><Route path="/result" element={<Result />} /></Routes>
    </MemoryRouter>);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await userEvent.click(screen.getByRole("link", { name: "Replace original photo" }));
    await act(async () => finish(successfulScan.result!));
    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", replacement.frame.imageBase64);
    expect(screen.getByTestId("result-focus-frame")).toHaveAttribute("data-focus-mode", "full_frame");
    expect(screen.queryByTestId("focused-part-window")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Photo view options" }));
    expect(screen.getByRole("button", { name: "Original", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("heading", { level: 1, name: "Alternator" })).not.toBeInTheDocument();
    expect(screen.getByText("Replacement photo is not analyzed.")).toBeInTheDocument();
    expect(getLookups()).toHaveLength(0);
  });

  it("shows the streamlined Google Lens identification result", async () => {
    renderResult(successfulScan);

    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    expect(screen.getByTestId("result-focus-frame")).toHaveAttribute("data-focus-mode", "full_frame");
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute(
      "src",
      "data:image/jpeg;base64,test-image",
    );
    expect(screen.getAllByText("It charges the battery while the engine runs.").length).toBeGreaterThan(0);
    expect(screen.getByText(/high confidence/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask about this" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add angle" })).toHaveAttribute("href", "/scan");
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Other possible matches" })).toBeInTheDocument();
    // Secondary mechanic/shop panels stay tucked away in the More tools sheet until opened.
    expect(screen.queryByRole("region", { name: "Replacement fitment" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Safety recalls" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Inspection photos" })).not.toBeInTheDocument();
  });

  it.each([
    ["groq", "qwen/qwen3.8-27b", "primary"],
    ["huggingface", "google/gemma-4-31b-it:free", "gemini_not_configured"],
  ] as const)("describes a %s winner as cloud analysis without inventing a fallback cause", (provider, model, fallbackReason) => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        modelRun: {
          provider,
          model,
          latencyMs: 1234,
          fallbackReason,
          ocrUsed: false,
        },
      },
    });

    expect(
      screen.getByText("Analysis completed using a DeepSpec cloud model. Double-check critical details before relying on it."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/main one was busy|backup model/i)).not.toBeInTheDocument();
  });

  it("does not add an alternate route notice to a Gemini result", () => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        modelRun: {
          provider: "gemini",
          model: "gemini-2.5-flash",
          latencyMs: 1000,
          ocrUsed: false,
        },
      },
    });

    expect(screen.queryByText(/Analysis completed using/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/main one was busy|backup model/i)).not.toBeInTheDocument();
  });

  it("describes an Ollama winner as locally hosted without naming provider internals", () => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        modelRun: {
          provider: "ollama",
          model: "qwen2.5vl:7b",
          latencyMs: 900,
          ocrUsed: false,
        },
      },
    });

    expect(
      screen.getByText("Analysis completed using a locally hosted model. Double-check critical details before relying on it."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ollama|main one was busy|backup model/i)).not.toBeInTheDocument();
  });

  it("keeps the on-device offline warning distinct from hosted route notices", () => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        modelRun: {
          provider: "on-device",
          model: "SmolVLM-256M",
          latencyMs: 10,
          fallbackReason: "offline",
          ocrUsed: false,
        },
      },
    });

    expect(
      screen.getByText("Offline estimate from the on-device model. Reconnect for a full Deep Spec analysis."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Analysis completed using/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/main one was busy|backup model/i)).not.toBeInTheDocument();
  });

  it("restores detected label text and exact research tools in the Text tab", async () => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        evidence: [
          ...successfulScan.result!.evidence,
          "OCR label text: DENSO 104210-1230",
        ],
      },
    });

    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Text" }));
    expect(screen.getByRole("region", { name: "Text output" })).toBeInTheDocument();
    expect(screen.getByText("DENSO 104210-1230")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Search exact" })).toHaveAttribute("href", "https://www.google.com/search?q=DENSO%20104210-1230");
    expect(screen.getByRole("link", { name: "Search with part" })).toHaveAttribute("href", "https://www.google.com/search?q=DENSO%20104210-1230%20Alternator%20car%20part");
    expect(screen.getByTestId("result-photo-panel")).not.toContainElement(screen.getByTestId("result-overview-panel"));
    expect(screen.getByTestId("result-photo-canvas")).not.toContainElement(screen.getByRole("heading", { level: 1, name: "Alternator" }));
  });

  it("opens returned research and video references from the full AI view", async () => {
    renderResult({ ...successfulScan, result: { ...successfulScan.result!, sourceLinks: [
      ...successfulScan.result!.sourceLinks,
      { label: "Video inspection", url: "https://youtu.be/inspection", sourceType: "reference" },
    ] } });
    await userEvent.click(screen.getByRole("tab", { name: "Sources" }));
    expect(screen.getByRole("link", { name: /Search this part/ })).toHaveAttribute("href", successfulScan.result!.sourceLinks[0].url);
    expect(screen.getByRole("link", { name: /Video inspection/ })).toHaveAttribute("href", "https://youtu.be/inspection");
    expect(screen.getByRole("link", { name: /Search YouTube/ })).toHaveAttribute("href", "https://www.youtube.com/results?search_query=Alternator%20car%20part");
  });

  it("keeps weak results simple without retake spam", () => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        confidence: "low",
        candidateMatches: [],
        evidenceRegions: [],
        needsBetterPhoto: true,
        safetyTriage: "needs_better_photo",
        sourceLinks: [],
      },
    });

    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    expect(screen.queryByText("Still missing")).not.toBeInTheDocument();
    expect(screen.queryByText(/Likely/)).not.toBeInTheDocument();
    expect(screen.queryByText("More evidence")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Capture another angle" })).not.toBeInTheDocument();
  });

  it("turns matched dataset source evidence into a reference link inside Export tools", async () => {
    const user = userEvent.setup();
    const sourceUrl =
      "https://huggingface.co/datasets/DrBimmer/car-parts-and-damage-dataset/resolve/main/Car%20damages%20dataset/File1/img/Car%20damages%20100.png";

    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        evidence: [
          "Local dataset match: Front-bumper (part, 12 labeled samples)",
          `Dataset source: ${sourceUrl}`,
        ],
      },
    });

    await openToolsTab(user, "Export");
    expect(screen.getByRole("link", { name: "Hugging Face source 1" })).toHaveAttribute("href", sourceUrl);
    expect(screen.queryByRole("link", { name: "Dataset source" })).not.toBeInTheDocument();
  });

  it("shows safety-critical guidance", () => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        partName: "Brake caliper",
        scanCategory: "brakes",
        safetyTriage: "needs_professional",
        isSafetyCritical: true,
      },
    });

    expect(screen.getByText("Professional check needed")).toBeInTheDocument();
    expect(screen.getByText(/Verify before driving/)).toBeInTheDocument();
  });

  it("shows incomplete data guidance when the scan needs a better photo", () => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        confidence: "low",
        safetyTriage: "needs_better_photo",
        needsBetterPhoto: true,
      },
    });

    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    expect(screen.queryByText("Incomplete data")).not.toBeInTheDocument();
    expect(screen.queryByText("Better photo needed")).not.toBeInTheDocument();
    expect(screen.queryByText("More evidence")).not.toBeInTheDocument();
  });

  it("shows low-confidence uncertainty separately from better-photo cases", () => {
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        confidence: "low",
        safetyTriage: "can_help",
        needsBetterPhoto: false,
      },
    });

    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    expect(screen.queryByText("Low-confidence result")).not.toBeInTheDocument();
  });

  it("shows a friendly AI error while keeping the captured image", () => {
    renderResult({
      frame,
      errorMessage: "Too many AI lookups right now. Try again in a few minutes.",
      errorCode: "rate_limited",
      analyzedAt: "2026-05-16T00:00:05.000Z",
    });

    expect(screen.getByText("Provider unavailable")).toBeInTheDocument();
    expect(screen.getByText("AI provider is rate-limited")).toBeInTheDocument();
    expect(screen.getByText("Too many AI lookups right now. Try again in a few minutes.")).toBeInTheDocument();
    expect(screen.getByText(/not proof the model identified the part incorrectly/i)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute(
      "src",
      "data:image/jpeg;base64,test-image",
    );
    expect(screen.getByRole("button", { name: "Try again later" })).toBeInTheDocument();
  });

  it.each([
    ["incomplete_response", "AI response was incomplete", true],
    ["response_blocked", "AI could not complete this request", false],
  ] as const)("keeps the original photo and correct recovery controls for %s", (errorCode, title, canRetry) => {
    const identify = vi.spyOn(aiService, "identifyCapturedFrame");
    renderResult({ frame, errorCode, errorMessage: "No complete inspection result was produced.", analyzedAt: "2026-05-16T00:00:05.000Z" });
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", frame.imageBase64);
    expect(screen.queryByRole("button", { name: "Ask about this" })).not.toBeInTheDocument();
    expect(identify).not.toHaveBeenCalled();
    if (canRetry) expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    else expect(screen.queryByRole("button", { name: /Try again|Change request/ })).not.toBeInTheDocument();
    expect(getLookups().every((lookup) => !lookup.result)).toBe(true);
  });

  it("stops offering a retry when an initial network failure becomes a provider block", async () => {
    const identify = vi.spyOn(aiService, "identifyCapturedFrame").mockRejectedValue(new aiService.AIServiceError("response_blocked", "The provider declined this analysis."));
    renderResult({ frame, errorCode: "network", errorMessage: "Initial connection failure.", analyzedAt: "2026-05-16T00:00:05.000Z" });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("AI could not complete this request")).toBeInTheDocument();
    expect(screen.getByText("The provider declined this analysis.")).toBeInTheDocument();
    expect(screen.queryByText("Initial connection failure.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Try again|Change request/ })).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", frame.imageBase64);
    expect(identify).toHaveBeenCalledTimes(1);
  });

  it("opens a suggested area from a legacy scene without writing a correction against an unsaved index", async () => {
    const local = makeLookup({ result: { ...successfulScan.result!, sceneObjects: [
      { primary: false, name: "Starter motor", category: "electrical", regionLabel: "lower right" },
      { primary: false, name: "Unplaced part", category: "engine", regionLabel: "unknown" },
    ] } });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult(null, `/result/${local.id}`);
    await userEvent.click(await screen.findByRole("button", { name: "Select Starter motor" }));
    expect(screen.getByRole("region", { name: "Selected part details" })).toHaveTextContent("Starter motor");
    expect(screen.queryByRole("button", { name: "Select Unplaced part" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Correct area" })).toBeNull();
    expect(getLookup(local.id)?.isolatedObjects).toBeUndefined();
  });

  it("exposes horizontal part chips that spotlight the part and open its compact Lens detail card", async () => {
    const box = { x: 0.05, y: 0.1, width: 0.3, height: 0.4, confidence: 0.8 };
    renderResult({ ...successfulScan, isolatedObjects: [
      { name: "Alternator", category: "electrical", primary: true, focusBox: box, isolatedImageBase64: "" },
      { name: "Bracket", category: "engine", primary: false, focusBox: { ...box, x: 0.6 }, focusMode: "mask", isolatedImageBase64: "data:image/png;base64,YQ==" },
    ] });
    const parts = screen.getByRole("region", { name: "Parts in this photo" });
    await userEvent.click(within(parts).getByRole("button", { name: "Bracket", exact: true }));
    const details = screen.getByRole("region", { name: "Selected part details" });
    expect(details).toHaveTextContent("Bracket");
    expect(within(details).getByRole("button", { name: "Ask about this part" })).toBeEnabled();
    expect(within(details).getByRole("button", { name: "Deep re-scan part" })).toBeEnabled();
    expect(screen.getByTestId("lens-focused-label")).toHaveTextContent("Bracket");
    await userEvent.click(within(details).getByRole("button", { name: "All parts" }));
    expect(screen.getByRole("region", { name: "Parts in this photo" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Text" })).toBeInTheDocument();
  });

  it("opens an instant part chat using existing scan context without a second Vision API call", async () => {
    const box = { x: 0.05, y: 0.1, width: 0.3, height: 0.4, confidence: 0.8 };
    const local = makeLookup({ isolatedObjects: [
      { name: "Alternator", category: "electrical", primary: true, focusBox: box, isolatedImageBase64: "" },
      { name: "Bracket", category: "engine", primary: false, focusBox: { ...box, x: 0.6 }, focusMode: "mask", isolatedImageBase64: "data:image/png;base64,YQ==" },
    ] });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    const identify = vi.spyOn(aiService, "identifyCapturedFrame");
    renderResult(null, `/result/${local.id}`);
    await userEvent.click(await screen.findByRole("button", { name: "Select Bracket" }));
    const card = screen.getByRole("region", { name: "Selected part details" });
    expect(within(card).getByRole("img", { name: "Item view for Bracket" })).toHaveAttribute("src", "data:image/png;base64,YQ==");
    await userEvent.click(within(card).getByRole("button", { name: "Ask about this part" }));
    await screen.findByRole("heading", { name: "Ask DeepSpec" });
    expect(screen.getByRole("heading", { name: "Bracket" })).toBeInTheDocument();
    expect(identify).not.toHaveBeenCalled();
  });

  it("runs a deep re-scan on the selected component and resumes it without a second analysis", async () => {
    const box = { x: 0.05, y: 0.1, width: 0.3, height: 0.4, confidence: 0.8 };
    const local = makeLookup({ isolatedObjects: [
      { name: "Alternator", category: "electrical", primary: true, focusBox: box, isolatedImageBase64: "" },
      { name: "Bracket", category: "engine", primary: false, focusBox: { ...box, x: 0.6 }, focusMode: "mask", isolatedImageBase64: "data:image/png;base64,YQ==" },
    ] });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    const identify = vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue({ ...successfulScan.result!, partName: "Mounting bracket" });
    const open = async () => {
      await userEvent.click(await screen.findByRole("button", { name: "Select Bracket" }));
      const card = screen.getByRole("region", { name: "Selected part details" });
      expect(within(card).getByRole("img", { name: "Item view for Bracket" })).toHaveAttribute("src", "data:image/png;base64,YQ==");
      await userEvent.click(within(card).getByRole("button", { name: "Deep re-scan part" }));
      await screen.findByRole("heading", { name: "Mounting bracket" });
    };
    const first = renderResult(null, `/result/${local.id}`);
    await open();
    const child = getLookups().find(item => item.id !== local.id)!;
    expect(child.selectedPart?.rectangle.x).toBe(0.6);
    expect(child.photos?.[1].imageBase64).toBe("data:image/png;base64,YQ==");
    expect(getLookup(local.id)?.result?.partName).toBe("Alternator");
    first.unmount();
    renderResult(null, `/result/${local.id}`);
    await open();
    expect(identify).toHaveBeenCalledTimes(1);
    expect(getLookups()).toHaveLength(2);
  });

  it("saves an unsaved result before opening chat", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/result",
            state: withAccountRouteState(successfulScan),
          },
        ]}
      >
        <Routes>
          <Route path="/result" element={<Result />} />
          <Route path="/result/:id/chat" element={<p>Chat page</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Ask about this" }));

    expect(screen.getByText("Chat page")).toBeInTheDocument();
    const savedLookups = JSON.parse(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY)) ?? "[]") as Lookup[];
    expect(savedLookups).toHaveLength(1);
    expect(savedLookups[0].result?.partName).toBe("Alternator");
    expect(savedLookups[0].provenance).toMatchObject(successfulScan.provenance!);
    expect(savedLookups[0].trainingStatus).toBe("raw_unreviewed");
  });

  it("restores the latest successful scan after a refresh", () => {
    sessionStorage.setItem(accountStorageKey("deep-spec:latest-scan-state"), JSON.stringify(successfulScan));

    renderResult(null);

    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    expect(screen.getAllByText("It charges the battery while the engine runs.").length).toBeGreaterThan(0);
  });

  it("handles an unrouted result page without captured state", () => {
    renderResult(null, "/result");

    expect(screen.getByText("No frame captured.")).toBeInTheDocument();
  });

  it("never substitutes the latest scan for a missing routed result", async () => {
    sessionStorage.setItem(accountStorageKey("deep-spec:latest-scan-state"), JSON.stringify(successfulScan));
    let resolveRead: ((value: { ok: true; value: null }) => void) | undefined;
    cloudHistoryMocks.readCloudLookup.mockReturnValue(new Promise((resolve) => { resolveRead = resolve; }));

    renderResult(null, "/result/requested-scan");

    expect(screen.getAllByText("Loading saved scan...")).toHaveLength(2);
    await act(async () => { resolveRead?.({ ok: true, value: null }); });
    expect(await screen.findByRole("heading", { name: "Saved scan not found" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "Alternator" })).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Captured car part" })).not.toBeInTheDocument();
  });

  it("restores an exact cloud-only result after refresh and retains its photo, result, and chat", async () => {
    const cloudLookup = makeLookup({
      id: "cloud-only",
      frame: { imageBase64: "https://example.test/signed-cloud-photo", capturedAt: frame.capturedAt },
      result: { ...successfulScan.result!, partName: "Cloud-only starter" },
      chatHistory: [{ id: "cloud-chat", role: "assistant", content: "Saved cloud guidance", timestamp: "2026-05-16T00:01:00.000Z" }],
    });
    cloudHistoryMocks.readCloudLookup.mockResolvedValue({ ok: true, value: cloudLookup });

    renderResult(null, "/result/cloud-only");

    expect(await screen.findByRole("heading", { level: 1, name: "Cloud-only starter" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", "https://example.test/signed-cloud-photo");
    await userEvent.click(screen.getByRole("button", { name: "Ask about this" }));
    expect(await screen.findByText("Saved cloud guidance")).toBeInTheDocument();
    expect(getLookup("cloud-only")).toMatchObject({
      id: "cloud-only",
      frame: cloudLookup.frame,
      result: { partName: "Cloud-only starter" },
      chatHistory: cloudLookup.chatHistory,
    });
  });

  it("shows not found for an exact cloud miss", async () => {
    renderResult(null, "/result/missing-cloud-scan");

    expect(await screen.findByRole("heading", { name: "Saved scan not found" })).toBeInTheDocument();
    expect(screen.getByText("No scan with this link exists in your signed-in account.")).toBeInTheDocument();
  });

  it("directs a missing device result to saved scans without cloud restoration or an impossible retry when sync is off", async () => {
    vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "false");
    sessionStorage.setItem(accountStorageKey("deep-spec:latest-scan-state"), JSON.stringify(successfulScan));
    cloudHistoryMocks.readCloudLookup.mockResolvedValue({ ok: true, value: makeLookup({ id: "cloud-only" }) });

    renderResult(null, "/result/cloud-only");

    expect(await screen.findByText("Cloud history is off. This scan is not saved on this device. Open saved scans to choose an available device record.")).toBeInTheDocument();
    expect(cloudHistoryMocks.readCloudLookup).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Retry loading" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "Alternator" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Open saved scans" }));
    expect(screen.getByText("Saved scans page")).toBeInTheDocument();
  });

  it("still restores an exact device result when cloud sync is off", async () => {
    vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "false");
    const local = makeLookup();
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));

    renderResult(null, `/result/${local.id}`);

    expect(await screen.findByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    expect(cloudHistoryMocks.readCloudLookup).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Retry loading" })).not.toBeInTheDocument();
  });

  it("shows a retryable cloud outage without showing another scan", async () => {
    const restored = makeLookup({ id: "retry-cloud", result: { ...successfulScan.result!, partName: "Recovered starter" } });
    cloudHistoryMocks.readCloudLookup
      .mockResolvedValueOnce({ ok: false, message: "Cloud history is temporarily unavailable." })
      .mockResolvedValueOnce({ ok: true, value: restored });

    renderResult(null, "/result/retry-cloud");

    expect(await screen.findByRole("heading", { name: "Saved scan unavailable" })).toBeInTheDocument();
    expect(screen.getByText("Cloud history is temporarily unavailable.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry loading" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Recovered starter" })).toBeInTheDocument();
  });

  it("does not reveal a cloud response after the active account changes", async () => {
    let resolveRead: ((value: { ok: true; value: Lookup }) => void) | undefined;
    cloudHistoryMocks.readCloudLookup.mockReturnValue(new Promise((resolve) => { resolveRead = resolve; }));
    const foreignLookup = makeLookup({ id: "account-bound", result: { ...successfulScan.result!, partName: "Private account result" } });

    renderResult(null, "/result/account-bound");
    setActiveAccount("other-user");
    resolveRead?.({ ok: true, value: foreignLookup });

    await waitFor(() => expect(screen.queryByText("Loading saved scan...")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Saved scan unavailable" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Private account result" })).not.toBeInTheDocument();
  });

  it("captures distrust and a reason for a saved scan", async () => {
    const user = userEvent.setup();
    const lookup = makeLookup();
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));

    renderResult(null, `/result/${lookup.id}`);

    await openToolsTab(user, "Feedback");
    await user.click(screen.getByRole("button", { name: "Why or why not" }));
    await user.type(screen.getByLabelText("Why or why not"), "It was the starter.");

    const savedLookup = JSON.parse(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY)) ?? "[]")[0] as Lookup;
    expect(savedLookup.rating).toBe("down");
    expect(savedLookup.correction).toBe("It was the starter.");
    expect(savedLookup.trainingLabel).toBe("It was the starter.");
    expect(savedLookup.trainingStatus).toBe("user_corrected");
  }, 30000);

  it("marks a trusted scan with a positive rating", async () => {
    const user = userEvent.setup();
    const lookup = makeLookup();
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));

    renderResult(null, `/result/${lookup.id}`);

    await openToolsTab(user, "Feedback");
    expect(screen.getByTestId("trust-control")).toHaveTextContent("Do you trust this scan?");
    await user.click(screen.getByRole("button", { name: "Yes" }));

    const savedLookup = JSON.parse(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY)) ?? "[]")[0] as Lookup;
    expect(savedLookup.rating).toBe("up");
  }, 30000);

  it("keeps failed feedback edits visible and retries saving them without claiming success", async () => {
    const user = userEvent.setup();
    const lookup = makeLookup();
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    localStorage.setItem(key, JSON.stringify([lookup]));
    renderResult(null, `/result/${lookup.id}`);
    await openToolsTab(user, "Feedback");
    const originalSetItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      originalSetItem.call(this, name, value);
    });

    fireEvent.click(screen.getByRole("button", { name: "Why or why not" }));
    fireEvent.change(screen.getByLabelText("Why or why not"), { target: { value: "Actually a starter" } });
    expect(screen.getByLabelText("Why or why not")).toHaveValue("Actually a starter");
    expect(screen.getByTestId("trust-control")).toHaveTextContent("Feedback is not saved.");
    expect(screen.getByTestId("trust-control")).not.toHaveTextContent("Feedback is saved with this scan.");
    expect(getLookup(lookup.id)).toMatchObject({ rating: null, correction: null });

    write.mockRestore();
    fireEvent.click(within(screen.getByTestId("trust-control")).getByRole("button", { name: "Retry saving feedback" }));
    expect(getLookup(lookup.id)).toMatchObject({ rating: "down", correction: "Actually a starter", trainingLabel: "Actually a starter" });
    expect(within(screen.getByTestId("trust-control")).queryByRole("button", { name: "Retry saving feedback" })).not.toBeInTheDocument();
    expect(screen.getByTestId("trust-control")).toHaveTextContent("Feedback is saved with this scan.");
  });

  it("preserves a failed rating when a later correction write succeeds", async () => {
    const user = userEvent.setup();
    const lookup = makeLookup();
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    localStorage.setItem(key, JSON.stringify([lookup]));
    renderResult(null, `/result/${lookup.id}`);
    await openToolsTab(user, "Feedback");
    const originalSetItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      originalSetItem.call(this, name, value);
    });
    fireEvent.click(screen.getByRole("button", { name: "Why or why not" }));
    expect(getLookup(lookup.id)?.rating).toBeNull();
    write.mockRestore();
    fireEvent.change(screen.getByLabelText("Why or why not"), { target: { value: "Starter label visible" } });
    expect(getLookup(lookup.id)).toMatchObject({ rating: "down", correction: "Starter label visible" });
    expect(screen.getByTestId("trust-control")).toHaveTextContent("Feedback is saved with this scan.");
  });

  it("preserves another tab's latest rating when editing a correction", async () => {
    const user = userEvent.setup();
    const lookup = { ...makeLookup(), rating: "down" as const };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    renderResult(null, `/result/${lookup.id}`);
    await openToolsTab(user, "Feedback");
    expect(updateLookup(lookup.id, { rating: "up" }).ok).toBe(true);

    fireEvent.change(screen.getByLabelText("Why or why not"), { target: { value: "New detail from this tab" } });

    expect(getLookup(lookup.id)).toMatchObject({ rating: "up", correction: "New detail from this tab" });
  });

  it("does not overwrite another tab's rating when retrying only a failed correction", async () => {
    const user = userEvent.setup();
    const lookup = { ...makeLookup(), rating: "down" as const };
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    localStorage.setItem(key, JSON.stringify([lookup]));
    renderResult(null, `/result/${lookup.id}`);
    await openToolsTab(user, "Feedback");
    const originalSetItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      originalSetItem.call(this, name, value);
    });
    fireEvent.change(screen.getByLabelText("Why or why not"), { target: { value: "Keep my correction" } });
    write.mockRestore();
    expect(updateLookup(lookup.id, { rating: "up" }).ok).toBe(true);
    fireEvent.click(within(screen.getByTestId("trust-control")).getByRole("button", { name: "Retry saving feedback" }));

    expect(getLookup(lookup.id)).toMatchObject({ rating: "up", correction: "Keep my correction" });
  });

  it("keeps pending feedback when an inspection is saved on the same page", async () => {
    const user = userEvent.setup();
    const lookup = makeLookup();
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    localStorage.setItem(key, JSON.stringify([lookup]));
    renderResult(null, `/result/${lookup.id}`);
    await openToolsTab(user, "Feedback");
    const originalSetItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      originalSetItem.call(this, name, value);
    });
    fireEvent.click(screen.getByRole("button", { name: "Why or why not" }));
    fireEvent.change(screen.getByLabelText("Why or why not"), { target: { value: "Pending correction" } });
    write.mockRestore();

    await user.click(screen.getByRole("tab", { name: "Inspection", exact: true }));
    fireEvent.click(screen.getByText("Human inspection — optional"));
    fireEvent.change(screen.getByLabelText("Inspector name (self-reported)"), { target: { value: "Test inspector" } });
    fireEvent.click(screen.getByRole("button", { name: "Save inspection" }));
    expect(getLookup(lookup.id)?.inspection?.inspectorName).toBe("Test inspector");
    expect(getLookup(lookup.id)?.correction).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Feedback", exact: true }));
    expect(screen.getByLabelText("Why or why not")).toHaveValue("Pending correction");
    expect(screen.getByTestId("trust-control")).toHaveTextContent("Feedback is not saved.");

    fireEvent.click(within(screen.getByTestId("trust-control")).getByRole("button", { name: "Retry saving feedback" }));
    expect(getLookup(lookup.id)).toMatchObject({ rating: "down", correction: "Pending correction", inspection: { inspectorName: "Test inspector" } });
  });

  it("keeps share and export report actions on a saved scan", async () => {
    const user = userEvent.setup();
    const lookup = makeLookup();
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));

    renderResult(null, `/result/${lookup.id}`);

    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
    await openToolsTab(user, "Export");
    expect(within(screen.getByTestId("report-actions")).getByRole("button", { name: "Share" })).toBeInTheDocument();
    expect(within(screen.getByTestId("report-actions")).getByRole("button", { name: "Export" })).toBeInTheDocument();
  });

  it("stays quiet when the user dismisses the native share sheet", async () => {
    const user = userEvent.setup();
    const lookup = makeLookup();
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    const share = vi.fn().mockRejectedValue(new DOMException("Share canceled", "AbortError"));
    Object.defineProperty(navigator, "share", { configurable: true, value: share });

    try {
      renderResult(null, `/result/${lookup.id}`);
      await openToolsTab(user, "Export");
      await user.click(within(screen.getByTestId("report-actions")).getByRole("button", { name: "Share" }));

      expect(share).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("report-actions")).not.toHaveTextContent(/won't share/i);
    } finally {
      Reflect.deleteProperty(navigator, "share");
    }
  });

  it("still tells the user when sharing genuinely fails", async () => {
    const user = userEvent.setup();
    const lookup = makeLookup();
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    const share = vi.fn().mockRejectedValue(new DOMException("Not allowed", "NotAllowedError"));
    Object.defineProperty(navigator, "share", { configurable: true, value: share });

    try {
      renderResult(null, `/result/${lookup.id}`);
      await openToolsTab(user, "Export");
      await user.click(within(screen.getByTestId("report-actions")).getByRole("button", { name: "Share" }));

      expect(screen.getByTestId("report-actions")).toHaveTextContent(/won't share/i);
    } finally {
      Reflect.deleteProperty(navigator, "share");
    }
  });

  it("allows retrying an unsaved failed scan when online", async () => {
    const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const identifySpy = vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue(successfulScan.result!);

    renderResult({
      frame,
      errorMessage: "Network error",
      errorCode: "network",
      analyzedAt: "2026-05-16T00:00:05.000Z",
    });

    expect(screen.getByText("Provider unavailable")).toBeInTheDocument();
    expect(screen.getByText("AI provider could not be reached")).toBeInTheDocument();
    expect(screen.getByText("Network error")).toBeInTheDocument();
    expect(screen.getByText(/Connection is active/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(identifySpy).toHaveBeenCalledWith(frame, undefined, undefined, { vehicleContext: undefined });
    expect(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))).toBeNull();
    expect(screen.queryByText("Provider unavailable")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();

    onlineSpy.mockRestore();
  });

  it.each(["Save", "Save inspection"])("preserves a successful cloud retry in report and %s under its original id", async (saveAction) => {
    const user = userEvent.setup();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue(successfulScan.result!);
    const failedLookup = makeLookup({
      result: undefined, errorCode: "network", errorMessage: "Network error", analyzedAt: undefined,
      scanCategory: "unknown", trainingLabel: "unlabeled",
      notes: "Keep this intake note",
      inspection: { ...emptyPartInspection, inspectorName: "Pat", inspectedAt: "2026-09-19T12:00:00.000Z" },
      chatHistory: [{ id: "message-1", role: "user", content: "Original question", timestamp: "2026-09-19T12:00:00.000Z" }],
    });
    renderResult({ frame, errorCode: "network", errorMessage: "Network error", savedLookup: failedLookup }, `/result/${failedLookup.id}`);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    const report = vi.spyOn(reportService, "buildScanReport");
    await openToolsTab(user, "Export");
    await user.click(within(screen.getByTestId("report-actions")).getByRole("button", { name: "Share", exact: true }));
    expect(report).toHaveBeenCalledWith(expect.objectContaining({
      result: expect.objectContaining({ partName: "Alternator", fitmentConfidence: "needs_vehicle_context", requiredNextEvidence: expect.arrayContaining(["VIN"]) }),
      errorCode: undefined, errorMessage: undefined,
    }));
    if (saveAction === "Save inspection") {
      await user.click(screen.getByRole("tab", { name: "Inspection", exact: true }));
      await user.click(screen.getByText("Human inspection — saved"));
      await user.click(screen.getByRole("button", { name: saveAction, exact: true }));
    } else {
      await user.click(screen.getByRole("button", { name: "Close" }));
      await user.click(screen.getByRole("button", { name: saveAction, exact: true }));
    }
    expect(getLookups()).toHaveLength(1);
    expect(getLookup(failedLookup.id)).toMatchObject({
      id: failedLookup.id, result: { partName: "Alternator", fitmentConfidence: "needs_vehicle_context", requiredNextEvidence: expect.arrayContaining(["VIN"]) }, notes: failedLookup.notes,
      inspection: expect.objectContaining({ inspectorName: "Pat", functionalStatus: "not_tested" }), chatHistory: failedLookup.chatHistory,
      trainingLabel: "Alternator", scanCategory: "electrical", trainingStatus: "raw_unreviewed",
      provenance: { analysisSource: "manual_retry" },
    });
    expect(getLookup(failedLookup.id)?.errorCode).toBeUndefined();
    expect(getLookup(failedLookup.id)?.errorMessage).toBeUndefined();
    expect(screen.queryByText("Network error")).not.toBeInTheDocument();
  });

  it.each(["device", "unsaved"])("retains vehicle context and fitment safeguards on a %s retry", async (source) => {
    const vehicleContext = { year: "2012", make: "Honda", model: "Civic" };
    const identifySpy = vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue({ ...successfulScan.result!, fitmentConfidence: "supported" });
    const failure = { frame, vehicleContext, errorCode: "network", errorMessage: "Network error" };
    if (source === "device") {
      const failedLookup = makeLookup({ ...failure, result: undefined });
      localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([failedLookup]));
      renderResult(null, `/result/${failedLookup.id}`);
    } else renderResult(failure);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(identifySpy).toHaveBeenCalledWith(frame, undefined, undefined, { vehicleContext });
    if (source === "unsaved") await userEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(getLookups()[0]).toMatchObject({ vehicleContext, result: { fitmentConfidence: "needs_vehicle_context", requiredNextEvidence: expect.arrayContaining(["VIN"]) } });
  });

  it.each(["device", "unsaved"])("preserves independent photo metadata on a %s retry and subsequent save", async (source) => {
    const photos = [
      { ...frame, id: "first", label: "overview" as const },
      { ...frame, id: "second", label: "other" as const, imageBase64: "data:image/jpeg;base64,c2Vjb25k" },
    ];
    const failure: ScanAnalysisState = { frame, photos, photoRelationship: "independent", errorCode: "network", errorMessage: "Network error" };
    const identify = vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue(successfulScan.result!);
    if (source === "device") {
      const saved = makeLookup({ ...failure, result: undefined });
      localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([saved]));
      renderResult(null, `/result/${saved.id}`);
    } else renderResult(failure);
    expect(screen.getByText(/Independent examples — do not assume/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(identify).toHaveBeenCalledExactlyOnceWith(frame, undefined, undefined, expect.objectContaining({ photos, photoRelationship: "independent" }));
    if (source === "unsaved") await userEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(getLookups()).toHaveLength(1);
    expect(getLookups()[0]).toMatchObject({ photos, photoRelationship: "independent" });
  });

  it("retries a failed cloud-only HTTPS photo with a data URL and retains vehicle context and identity", async () => {
    const vehicleContext = { year: "2012", make: "Honda", model: "Civic" };
    const cloudFrame = { ...frame, imageBase64: "https://example.test/private-photo.png?token=signed" };
    const focusBox = { x: 0.1, y: 0.2, width: 0.3, height: 0.4, confidence: 0 };
    const failedLookup = makeLookup({ frame: cloudFrame, vehicleContext, result: undefined, errorCode: "network", errorMessage: "Network error",
      photos: [{ ...cloudFrame, id: "cloud-overview", label: "overview" }],
      focusBox, focusMode: "crop", isolatedImageBase64: "",
      isolatedObjects: [{ name: "Alternator", category: "electrical", primary: true, focusBox, isolatedImageBase64: "", focusMode: "crop", correctedAt: "2026-11-05T01:00:00.000Z" }],
    });
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9XkAAAAASUVORK5CYII=";
    const blob = new Blob([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], { type: "image/png" });
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, blob: async () => blob });
    vi.stubGlobal("fetch", fetchSpy);
    const identifySpy = vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue({ ...successfulScan.result!, fitmentConfidence: "supported" });
    renderResult({ frame: cloudFrame, vehicleContext, errorCode: "network", errorMessage: "Network error", savedLookup: failedLookup }, `/result/${failedLookup.id}`);
    expect(getLookups()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { level: 1, name: "Alternator" });
    expect(fetchSpy).toHaveBeenCalledWith(cloudFrame.imageBase64, { signal: expect.any(AbortSignal), credentials: "omit" });
    expect(identifySpy).toHaveBeenCalledWith({ ...cloudFrame, imageBase64: `data:image/png;base64,${png}` }, undefined, undefined, { vehicleContext, photos: failedLookup.photos });
    expect(screen.getByTestId("result-focus-frame")).toHaveAttribute("data-focus-mode", "crop");
    expect(screen.getByRole("button", { name: "Select Alternator" })).toHaveStyle({ left: "10%", top: "20%" });
    await userEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(getLookups()).toHaveLength(1);
    expect(getLookup(failedLookup.id)).toMatchObject({
      frame: { ...cloudFrame, imageBase64: `data:image/png;base64,${png}` },
      photos: failedLookup.photos, isolatedObjects: failedLookup.isolatedObjects, focusBox, focusMode: "crop", isolatedImageBase64: "",
      vehicleContext,
      result: { fitmentConfidence: "needs_vehicle_context" },
    });
  });

  it("shows a successful retry with a persistence warning when the durable write is full", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue(successfulScan.result!);
    const failedLookup = makeLookup({ result: undefined, errorCode: "network", errorMessage: "Network error" });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([failedLookup]));
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const originalSetItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      originalSetItem.call(this, name, value);
    });

    renderResult(null, `/result/${failedLookup.id}`);
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    expect(screen.getByText(/device storage is full/i)).toBeInTheDocument();
    expect(getLookup(failedLookup.id)?.result).toBeUndefined();
    expect(getLookup(failedLookup.id)?.errorMessage).toBe("Network error");
    expect(screen.queryByRole("link", { name: "Ask about this", exact: true })).not.toBeInTheDocument();
    const ask = screen.getByRole("button", { name: "Ask about this", exact: true });
    expect(ask).toBeDisabled();
    await user.click(ask);
    expect(screen.queryByLabelText("Ask a follow-up question")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();

    await openToolsTab(user, "Feedback");
    fireEvent.click(screen.getByRole("button", { name: "Why or why not" }));
    fireEvent.change(screen.getByLabelText("Why or why not"), { target: { value: "Starter label is visible" } });
    expect(screen.getByLabelText("Why or why not")).toHaveValue("Starter label is visible");

    await user.click(within(screen.getByTestId("trust-control")).getByRole("button", { name: "Retry saving scan result" }));
    expect(screen.getByLabelText("Why or why not")).toHaveValue("Starter label is visible");
    expect(within(screen.getByTestId("trust-control")).getByRole("button", { name: "Retry saving scan result" })).toBeInTheDocument();
    expect(getLookup(failedLookup.id)?.result).toBeUndefined();
    write.mockRestore();

    await user.click(within(screen.getByTestId("trust-control")).getByRole("button", { name: "Retry saving scan result" }));
    expect(getLookup(failedLookup.id)).toMatchObject({
      result: { partName: "Alternator" },
      rating: "down",
      correction: "Starter label is visible",
    });
    expect(getLookup(failedLookup.id)?.errorMessage).toBeUndefined();
    expect(within(screen.getByTestId("trust-control")).queryByRole("button", { name: "Retry saving scan result" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    const savedAsk = screen.getByRole("link", { name: "Ask about this", exact: true });
    expect(savedAsk).toHaveAttribute("href", `/result/${failedLookup.id}/chat`);
    await user.click(savedAsk);
    expect(screen.getByRole("heading", { name: "Alternator" })).toBeInTheDocument();
    expect(screen.getByLabelText("Ask a follow-up question")).toBeEnabled();
    expect(aiService.identifyCapturedFrame).toHaveBeenCalledTimes(1);
  });

  it.each([
    [false, "image/png", "photo"],
    [true, "text/html", "<html>expired link</html>"],
    [true, "image/png", "not an image"],
  ])("does not identify an unavailable or invalid cloud photo (%s / %s)", async (ok, type, content) => {
    const cloudFrame = { ...frame, imageBase64: "https://example.test/expired-photo" };
    const failedLookup = makeLookup({ frame: cloudFrame, result: undefined, errorCode: "network", errorMessage: "Network error" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok, blob: async () => new Blob([content], { type }) }));
    const identifySpy = vi.spyOn(aiService, "identifyCapturedFrame");
    renderResult({ frame: cloudFrame, errorCode: "network", errorMessage: "Network error", savedLookup: failedLookup }, `/result/${failedLookup.id}`);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText(/The saved photo/);
    expect(identifySpy).not.toHaveBeenCalled();
    expect(screen.queryByText("Network error")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Captured car part" })).toHaveAttribute("src", cloudFrame.imageBase64);
    expect(getLookup(failedLookup.id)?.result).toBeUndefined();
  });

  it("does not identify a cloud photo after the account changes during download", async () => {
    const cloudFrame = { ...frame, imageBase64: "https://example.test/private-photo.png" };
    const failedLookup = makeLookup({ frame: cloudFrame, result: undefined, errorCode: "network", errorMessage: "Network error" });
    let finishDownload!: (blob: Blob) => void;
    const download = new Promise<Blob>((resolve) => { finishDownload = resolve; });
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, blob: () => download });
    vi.stubGlobal("fetch", fetchSpy);
    const identifySpy = vi.spyOn(aiService, "identifyCapturedFrame");
    renderResult({ frame: cloudFrame, errorCode: "network", errorMessage: "Network error", savedLookup: failedLookup }, `/result/${failedLookup.id}`);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    setActiveAccount("other-user");
    finishDownload(new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled());
    expect(identifySpy).not.toHaveBeenCalled();
    expect(getLookups()).toEqual([]);
  });

  it.each(["resolve", "reject"])("ignores a pending retry after navigation when it will %s", async (outcome) => {
    const failedLookup = makeLookup({ id: "failed-route", result: undefined, errorCode: "network", errorMessage: "Network error" });
    const nextLookup = makeLookup({ id: "next-route", result: { ...successfulScan.result!, partName: "Starter motor" } });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([failedLookup, nextLookup]));
    const original = getLookup(failedLookup.id);
    let finish!: (value: NonNullable<ScanAnalysisState["result"]>) => void;
    let fail!: (reason: Error) => void;
    const identify = vi.spyOn(aiService, "identifyCapturedFrame").mockImplementation(() => new Promise((resolve, reject) => { finish = resolve; fail = reject; }));
    render(
      <MemoryRouter initialEntries={["/result/failed-route"]}>
        <Link to="/result/next-route">Open another result</Link>
        <Routes><Route path="/result/:id" element={<Result />} /></Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(identify).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole("link", { name: "Open another result" }));
    await act(async () => { if (outcome === "resolve") finish(successfulScan.result!); else fail(new Error("Offline")); });
    expect(getLookup(failedLookup.id)).toEqual(original);
    expect(screen.getByRole("heading", { level: 1, name: "Starter motor" })).toBeInTheDocument();
  });

  it("keeps saved-scan retry active through StrictMode effect replay", async () => {
    const failedLookup = makeLookup({ result: undefined, errorMessage: "Network error", errorCode: "network", analyzedAt: undefined });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([failedLookup]));
    const identify = vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue(successfulScan.result!);
    render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/result/${failedLookup.id}`]}>
          <Routes><Route path="/result/:id" element={<Result />} /></Routes>
        </MemoryRouter>
      </StrictMode>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(identify).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
  });

  it("allows retrying a saved failed scan when online", async () => {
    const failedLookup = makeLookup({
      result: undefined,
      errorMessage: "Network error",
      errorCode: "network",
      analyzedAt: undefined,
    });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([failedLookup]));

    const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const identifySpy = vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue(successfulScan.result!);

    renderResult(null, `/result/${failedLookup.id}`);

    expect(screen.getByText("Provider unavailable")).toBeInTheDocument();
    expect(screen.getByText("AI provider could not be reached")).toBeInTheDocument();
    expect(screen.getByText("Network error")).toBeInTheDocument();
    expect(screen.getByText(/Connection is active/)).toBeInTheDocument();

    const retryButton = screen.getByRole("button", { name: "Try again" });
    await userEvent.click(retryButton);

    expect(identifySpy).toHaveBeenCalledWith(failedLookup.frame, undefined, undefined, { vehicleContext: undefined });

    const savedLookups = JSON.parse(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY)) ?? "[]") as Lookup[];
    expect(savedLookups[0].result?.partName).toBe("Alternator");
    expect(savedLookups[0].errorMessage).toBeUndefined();
    expect(savedLookups[0].provenance.analysisSource).toBe("manual_retry");

    expect(screen.queryByText("Provider unavailable")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Alternator" })).toBeInTheDocument();
    expect(screen.getAllByText("It charges the battery while the engine runs.").length).toBeGreaterThan(0);

    onlineSpy.mockRestore();
  });

  it("disables retry button when offline", () => {
    const failedLookup = makeLookup({
      result: undefined,
      errorMessage: "Network error",
      errorCode: "network",
      analyzedAt: undefined,
    });
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([failedLookup]));

    const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    renderResult(null, `/result/${failedLookup.id}`);

    expect(screen.getByText(/Offline\. Reconnect to retry/)).toBeInTheDocument();
    const retryButton = screen.getByRole("button", { name: "Try again" });
    expect(retryButton).toBeDisabled();

    onlineSpy.mockRestore();
  });

  it("hides the multi-photo strip when there is only 1 photo and shows it when there are 2+ photos", () => {
    const single = renderResult({
      ...successfulScan,
      photos: [{ ...frame, id: "photo-1", label: "overview" }],
    });
    expect(screen.queryByRole("navigation", { name: "Inspection photos" })).not.toBeInTheDocument();
    single.unmount();

    renderResult({
      ...successfulScan,
      photos: [
        { ...frame, id: "photo-1", label: "overview" },
        { ...frame, id: "photo-2", label: "close_up", imageBase64: "data:image/jpeg;base64,detail" },
      ],
    });
    expect(screen.getByRole("navigation", { name: "Inspection photos" })).toBeInTheDocument();
  });

  it("strips raw region prefixes and avoids mid-word truncation in visual observations", () => {
    const longObservation =
      "center: ribbed aluminum housing shows clean ventilation slots along the perimeter mounting flange without obvious cracking or oil residue.";
    renderResult({
      ...successfulScan,
      result: {
        ...successfulScan.result!,
        visibleObservations: [longObservation],
        evidence: ["upper left: multi-ribbed serpentine pulley sits cleanly aligned on the shaft."],
      },
    });
    const list = screen.getByTestId("lens-observations");
    expect(list).toHaveTextContent(
      "Ribbed aluminum housing shows clean ventilation slots along the perimeter mounting flange without obvious cracking or oil residue.",
    );
    expect(list).toHaveTextContent("Multi-ribbed serpentine pulley sits cleanly aligned on the shaft.");
    expect(list).not.toHaveTextContent(/center:|upper left:/i);
  });

  it("upgrades crop-only cutouts progressively in the background without blocking the stage", async () => {
    const box = { x: 0.1, y: 0.15, width: 0.35, height: 0.4, confidence: 0.9 };
    const upgradedMask = "data:image/png;base64,upgraded-mask";
    segmentationMocks.isolateSceneObjects.mockResolvedValueOnce([
      { name: "Alternator", category: "electrical", primary: true, focusBox: box, focusMode: "mask", isolatedImageBase64: upgradedMask },
    ]);

    renderResult({
      ...successfulScan,
      isolatedObjects: [
        { name: "Alternator", category: "electrical", primary: true, focusBox: box, focusMode: "crop", isolatedImageBase64: "" },
      ],
    });

    expect(await screen.findByAltText("Isolated Alternator")).toHaveAttribute("src", upgradedMask);
  });

  it("exposes a plain-English Quote & sanity check prompt that drafts grounded mechanic questions in Chat", async () => {
    const user = userEvent.setup();
    const local = makeLookup();
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    renderResult({ ...successfulScan, savedLookup: local }, `/result/${local.id}`);

    await user.click(screen.getByRole("link", { name: "Quote & sanity check" }));

    expect(await screen.findByRole("heading", { name: "Ask DeepSpec" })).toBeInTheDocument();
    expect(screen.getByLabelText("Ask a follow-up question")).toHaveValue(
      "Explain what this Alternator does in plain English, whether any visible issue looks urgent or minor, and what fair questions to ask a mechanic before paying for a quote.",
    );
  });
});

async function openToolsTab(
  user: ReturnType<typeof userEvent.setup>,
  tabName?: "Feedback" | "Inspection" | "Fitment" | "Export",
) {
  if (!screen.queryByRole("dialog", { name: "Shop and inspection tools" })) {
    await user.click(screen.getByRole("button", { name: /Shop & inspection tools/i }));
  }
  if (tabName) {
    await user.click(screen.getByRole("tab", { name: tabName, exact: true }));
  }
}

function renderResult(state: (ScanAnalysisState & { savedLookup?: Lookup }) | null, path = "/result") {
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: path,
          state: state ? withAccountRouteState(state) : null,
        },
      ]}
    >
      <Routes>
        <Route path="/result" element={<Result />} />
        <Route path="/result/:id" element={<Result />} />
        <Route path="/result/:id/chat" element={<Chat />} />
        <Route path="/history" element={<p>Saved scans page</p>} />
        <Route path="/scan" element={<p>Requested capture scanner</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function requestedResult(photoId: string): NonNullable<Lookup["result"]> {
  return { ...successfulScan.result!, conditionAssessment: {
    version: 1, observations: [{ id: "edge", text: "The mounting edge is partly hidden.", photoIds: [photoId] }], possibleCauses: [], unknowns: ["The far side is not visible."],
    nextEvidence: { kind: "photo", request: "Photograph the reverse side.", purpose: "Show the far side of the mounting edge.", photoIds: [photoId] },
  } };
}

function makeLookup(patch: Partial<Lookup> = {}): Lookup {
  return {
    id: "lookup-1",
    createdAt: "2026-05-16T00:00:00.000Z",
    frame,
    result: successfulScan.result,
    analyzedAt: successfulScan.analyzedAt,
    rating: null,
    correction: null,
    notes: "",
    scanCategory: "electrical",
    trainingLabel: "Alternator",
    trainingStatus: "raw_unreviewed",
    chatHistory: [],
    provenance: {
      analysisSource: "ai_detection",
      captureMode: "camera",
      savedAt: "2026-05-16T00:00:05.000Z",
    },
    ...patch,
  };
}
