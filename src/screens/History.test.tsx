import { accountStorageKey, setActiveAccount } from "../lib/accountScope";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { vi } from "vitest";
import History from "./History";
import { readCloudLookups } from "../services/cloudHistory";
import { getLookups, LOOKUPS_STORAGE_KEY, MAX_SAVED_LOOKUPS, recordCloudSaveAttempt, updateLookup } from "../services/storage";
import { syncLookupToCloud } from "../services/cloudSync";
import type { Lookup } from "../types";
import { emptyPartInspection } from "../lib/partInspection";

vi.mock("../services/cloudHistory", () => ({
  readCloudLookups: vi.fn(),
}));
vi.mock("../services/cloudSync", () => ({ syncLookupToCloud: vi.fn() }));

const readCloudLookupsMock = vi.mocked(readCloudLookups);

const lookup: Lookup = {
  id: "lookup-1",
  createdAt: "2026-05-16T00:00:00.000Z",
  frame: {
    imageBase64: "data:image/jpeg;base64,test-image",
    capturedAt: "2026-05-16T00:00:00.000Z",
  },
  result: {
    partName: "Alternator",
    confidence: "high",
    scanCategory: "electrical",
    candidateMatches: [],
    whatItDoes: "It charges the battery while the engine runs.",
    visibleObservations: ["Belt-driven housing is visible."],
    evidenceRegions: [],
    concerns: [],
    safetyTriage: "can_help",
    isSafetyCritical: false,
    nextAction: "Take another photo if needed.",
    needsBetterPhoto: false,
    evidence: ["The pulley and housing match an alternator."],
    sourceLinks: [],
  },
  analyzedAt: "2026-05-16T00:00:05.000Z",
  rating: "up",
  correction: null,
  notes: "",
  scanCategory: "electrical",
  trainingLabel: "Alternator",
  trainingStatus: "user_confirmed",
  chatHistory: [],
};

const bodyLookup: Lookup = {
  ...lookup,
  id: "lookup-2",
  result: {
    ...lookup.result,
    partName: "Rear bumper",
    scanCategory: "body",
  },
  rating: "down",
  correction: "Rear bumper",
  scanCategory: "body",
  trainingLabel: "Rear bumper",
  trainingStatus: "user_corrected",
};

describe("History", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "true");
    localStorage.clear();
    readCloudLookupsMock.mockReset();
    vi.mocked(syncLookupToCloud).mockReset();
    readCloudLookupsMock.mockResolvedValue({ ok: true, value: [] });
  });

  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it("shows device history without remote reads or cloud-save actions when sync is off", async () => {
    vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "false");
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    renderHistory();
    expect(await screen.findByRole("link", { name: /Alternator/ })).toBeInTheDocument();
    expect(screen.getByText("Cloud sync is off. Showing scans saved on this device.")).toBeInTheDocument();
    expect(screen.getByText("Device copy · Cloud sync is off")).toBeInTheDocument();
    expect(readCloudLookupsMock).not.toHaveBeenCalled();
    expect(vi.mocked(syncLookupToCloud)).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Save .* to cloud/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry cloud history" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export JSON" })).toBeEnabled();
  });

  it("requires ownership confirmation, supports cancellation, and imports only on explicit request", async () => {
    const raw = JSON.stringify([lookup]);
    localStorage.setItem(LOOKUPS_STORAGE_KEY, raw);
    renderHistory();
    const importButton = screen.getByRole("button", { name: "Import older scans" });
    expect(importButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "Download older scans backup" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: /Alternator/ })).not.toBeInTheDocument();
    const owner = screen.getByRole("checkbox", { name: /I own all these older scans/ });
    fireEvent.click(owner);
    fireEvent.click(screen.getByRole("button", { name: "Cancel recovery" }));
    expect(owner).not.toBeChecked();
    expect(getLookups()).toEqual([]);
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
    fireEvent.click(owner);
    fireEvent.click(importButton);
    expect(await screen.findByRole("link", { name: /Alternator/ })).toBeInTheDocument();
    expect(screen.getByText(/Recovered 1 scans/)).toBeInTheDocument();
    expect(vi.mocked(syncLookupToCloud)).not.toHaveBeenCalled();
    expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
  });

  it("offers owner-confirmed lossless backup for corrupt legacy data", async () => {
    const raw = '{unfinished';
    localStorage.setItem(LOOKUPS_STORAGE_KEY, raw);
    const createUrl = vi.fn((blob: Blob) => { expect(blob.type).toBe("application/json"); return "blob:legacy"; });
    vi.stubGlobal("URL", class extends URL { static createObjectURL = createUrl; static revokeObjectURL = vi.fn(); });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      renderHistory();
      expect(screen.getByText(/older records are damaged/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("checkbox", { name: /I own all these older scans/ }));
      expect(screen.getByRole("button", { name: "Import older scans" })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Download older scans backup" }));
      expect(createUrl).toHaveBeenCalledWith(expect.any(Blob));
      expect(click).toHaveBeenCalledOnce();
      const backup = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsText(createUrl.mock.calls[0][0]);
      });
      expect(JSON.parse(backup)).toEqual({ format: "deepspec-legacy-backup-v1", lookupsRaw: raw, chatsRaw: {} });
      expect(localStorage.getItem(LOOKUPS_STORAGE_KEY)).toBe(raw);
      expect(getLookups()).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("distinguishes unreadable device records from an empty library and leaves their bytes intact", async () => {
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const raw = '{"unfinished":';
    localStorage.setItem(key, raw);
    renderHistory();
    expect(await screen.findByRole("alert")).toHaveTextContent("Saved scans could not be read safely");
    expect(screen.queryByText("No saved scans yet")).not.toBeInTheDocument();
    expect(localStorage.getItem(key)).toBe(raw);
  });

  it("keeps cloud records available but warns that exports cannot include unreadable device changes", async () => {
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    localStorage.setItem(key, "{unfinished");
    readCloudLookupsMock.mockResolvedValue({ ok: true, value: [lookup] });
    renderHistory();
    expect(await screen.findByRole("link", { name: /Alternator/ })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Export includes only the records shown.");
    expect(localStorage.getItem(key)).toBe("{unfinished");
  });

  it("can retry a failed device read without changing saved records", async () => {
    const key = accountStorageKey(LOOKUPS_STORAGE_KEY);
    localStorage.setItem(key, JSON.stringify([lookup]));
    const originalRead = Storage.prototype.getItem;
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, name) {
      if (name === key) throw new DOMException("Unavailable", "SecurityError");
      return originalRead.call(this, name);
    });
    renderHistory();
    expect(await screen.findByRole("alert")).toHaveTextContent("Existing data was left unchanged");
    read.mockRestore();
    await userEvent.click(screen.getByRole("button", { name: "Retry reading saved scans" }));
    expect(await screen.findByRole("link", { name: /Alternator/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual([lookup]);
  });

  it("does not read another account from a stale recovery button", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), "not-json");
    renderHistory();
    const retry = await screen.findByRole("button", { name: "Retry reading saved scans" });
    setActiveAccount("other");
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([{ ...lookup, result: { ...lookup.result, partName: "Other account part" } }]));
    await userEvent.click(retry);
    expect(screen.queryByText("Other account part")).not.toBeInTheDocument();
  });

  it("refreshes a receipt while History stays open without refetching cloud history", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    renderHistory();
    await waitFor(() => expect(readCloudLookupsMock).toHaveBeenCalledTimes(1));
    act(() => { recordCloudSaveAttempt(lookup.id, { attemptId: "done", attemptedAt: new Date().toISOString(), status: "acknowledged", scope: "scan" }); });
    expect(await screen.findByText("Last cloud save acknowledged")).toBeInTheDocument();
    expect(readCloudLookupsMock).toHaveBeenCalledTimes(1);
  });

  it("retries current device content once and shows a failure without losing it", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    let complete!: (value: { ok: false; message: string }) => void;
    vi.mocked(syncLookupToCloud).mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    renderHistory();
    act(() => { updateLookup(lookup.id, { notes: "Latest receiving note" }); });
    const retry = screen.getByRole("button", { name: "Save Alternator to cloud" });
    await userEvent.click(retry);
    expect(retry).toBeDisabled();
    expect(syncLookupToCloud).toHaveBeenCalledTimes(1);
    expect(syncLookupToCloud).toHaveBeenCalledWith(expect.objectContaining({ notes: "Latest receiving note" }));
    await act(async () => { complete({ ok: false, message: "Cloud unavailable; retry later." }); });
    expect(screen.getByRole("status")).toHaveTextContent("Cloud unavailable");
    expect(getLookups()).toHaveLength(1);
    expect(retry).toBeEnabled();
  });

  it("discards a retry completion after changing accounts", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    let complete!: (value: { ok: true; message: string }) => void;
    vi.mocked(syncLookupToCloud).mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    renderHistory();
    await userEvent.click(screen.getByRole("button", { name: "Save Alternator to cloud" }));
    setActiveAccount("other");
    await act(async () => { complete({ ok: true, message: "Old account upload done" }); });
    expect(screen.queryByText("Old account upload done")).not.toBeInTheDocument();
    expect(getLookups()).toEqual([]);
  });

  it.each([false, true])("protects a newer cloud inspection already shown before retrying (storage failure: %s)", async (storageFailure) => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    const inspection = { ...emptyPartInspection, confirmedPartName: "Alternator", identityEvidence: "Stamped marking", inspectorName: "New inspector", inspectedAt: "2026-09-20T12:00:00.000Z" };
    readCloudLookupsMock.mockResolvedValue({ ok: true, value: [{ ...lookup, inspection }] });
    vi.mocked(syncLookupToCloud).mockResolvedValue({ ok: false, message: "Cloud unavailable" });
    renderHistory();
    await screen.findByText("Identity recorded by inspector");
    if (storageFailure) vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage unavailable"); });
    await userEvent.click(screen.getByRole("button", { name: "Save Alternator to cloud" }));
    if (storageFailure) {
      expect(syncLookupToCloud).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toHaveTextContent("stopped to protect the newer inspection");
      return;
    }
    expect(syncLookupToCloud).toHaveBeenCalledWith(expect.objectContaining({ inspection }));
    expect(getLookups()[0].inspection).toEqual(inspection);
  });

  it.each([
    [undefined, "Cloud save not confirmed for these changes"],
    [{ attemptId: "one", attemptedAt: "2026-09-20T12:00:00Z", status: "acknowledged", scope: "scan", shopAssociation: "private" }, "Shop job link is device-only"],
    [{ attemptId: "one", attemptedAt: "2026-09-20T12:00:00Z", status: "acknowledged", scope: "scan", shopAssociation: "cloud" }, "Linked to cloud shop job"],
    [{ attemptId: "one", attemptedAt: "2026-09-20T12:00:00Z", status: "unconfirmed", scope: "scan" }, "Cloud confirmation unavailable"],
    [{ attemptId: "one", attemptedAt: "2026-09-20T12:00:00Z", status: "failed", scope: "scan" }, "retry required"],
    [{ attemptId: "one", attemptedAt: "2026-09-20T12:00:00Z", status: "acknowledged", scope: "scan" }, "Last cloud save acknowledged"],
    [{ attemptId: "one", attemptedAt: "2026-09-20T12:00:00Z", status: "acknowledged", scope: "inspection" }, "Other changes not confirmed"],
    [{ attemptId: "one", attemptedAt: "2026-09-20T12:00:00Z", status: "acknowledged", scope: "chat" }, "Conversation saved to cloud · Other changes not confirmed"],
  ])("shows the persisted save outcome after opening history: %s", async (cloudSave, label) => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([{ ...lookup, cloudSave }]));
    renderHistory();
    expect(await screen.findByText(new RegExp(label as string))).toBeInTheDocument();
  });

  it("keeps a device record when removal is canceled", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderHistory();
    await userEvent.click(screen.getByRole("button", { name: "Remove Alternator from this device" }));
    expect(getLookups()).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Alternator/ })).toBeInTheDocument();
  });

  it("removes only the device record while retaining the cloud row and another account", async () => {
    setActiveAccount("other");
    const otherKey = accountStorageKey(LOOKUPS_STORAGE_KEY);
    localStorage.setItem(otherKey, JSON.stringify([lookup]));
    setActiveAccount("test-user");
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    readCloudLookupsMock.mockResolvedValue({ ok: true, value: [lookup] });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderHistory();
    await userEvent.click(screen.getByRole("button", { name: "Remove Alternator from this device" }));
    expect(getLookups()).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(otherKey)!)).toHaveLength(1);
    expect(await screen.findByRole("link", { name: /Alternator/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Alternator from this device" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Cloud records are not deleted");
  });

  it("retains the record and reports failure if device removal cannot be saved", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderHistory();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage unavailable"); });
    await userEvent.click(screen.getByRole("button", { name: "Remove Alternator from this device" }));
    expect(getLookups()).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Alternator/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("could not save");
  });

  it("rejects removal when the account changes while confirming", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    setActiveAccount("other");
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    setActiveAccount("test-user");
    vi.spyOn(window, "confirm").mockImplementation(() => { setActiveAccount("other"); return true; });
    renderHistory();
    await userEvent.click(screen.getByRole("button", { name: "Remove Alternator from this device" }));
    expect(getLookups()).toHaveLength(1);
    setActiveAccount("test-user");
    expect(getLookups()).toHaveLength(1);
  });

  it("shows an empty saved scan state only after cloud history loads", async () => {
    renderHistory();

    expect(screen.getByRole("heading", { name: "Saved scans" })).toBeInTheDocument();
    expect(screen.queryByText("No saved scans yet")).not.toBeInTheDocument();
    expect(await screen.findByText("No saved scans yet")).toBeInTheDocument();
  });

  it("shows a retryable cloud outage instead of a false empty state", async () => {
    readCloudLookupsMock.mockResolvedValue({ ok: false, message: "Cloud unavailable" });
    renderHistory();

    const alert = await screen.findByRole("alert", { name: "Cloud history unavailable" });
    expect(alert).toHaveTextContent("Cloud history could not load");
    expect(screen.getByRole("button", { name: "Retry cloud history" })).toBeInTheDocument();
    expect(screen.queryByText("No saved scans yet")).not.toBeInTheDocument();
  });

  it("keeps device records visible when cloud history rejects", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    readCloudLookupsMock.mockRejectedValue(new Error("network unavailable"));
    renderHistory();

    expect(await screen.findByRole("alert", { name: "Cloud history unavailable" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Alternator/ })).toBeInTheDocument();
    expect(screen.getByText("1/1 saved scans")).toBeInTheDocument();
    expect(screen.queryByText("No saved scans yet")).not.toBeInTheDocument();
  });

  it("recovers cloud history after retry", async () => {
    readCloudLookupsMock
      .mockResolvedValueOnce({ ok: false, message: "Cloud unavailable" })
      .mockResolvedValueOnce({ ok: true, value: [lookup] });
    renderHistory();

    await userEvent.click(await screen.findByRole("button", { name: "Retry cloud history" }));
    expect(await screen.findByRole("link", { name: /Alternator/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert", { name: "Cloud history unavailable" })).not.toBeInTheDocument();
    expect(readCloudLookupsMock).toHaveBeenCalledTimes(2);
  });

  it("discards a pending cloud load after the account scope changes", async () => {
    let complete!: (value: Awaited<ReturnType<typeof readCloudLookups>>) => void;
    readCloudLookupsMock.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    renderHistory();
    expect(await screen.findByText("Loading cloud history...")).toBeInTheDocument();

    setActiveAccount("other");
    setActiveAccount("test-user");
    await act(async () => { complete({ ok: true, value: [lookup] }); });

    expect(screen.queryByRole("link", { name: /Alternator/ })).not.toBeInTheDocument();
    expect(screen.queryByText("No saved scans yet")).not.toBeInTheDocument();
    expect(readCloudLookupsMock).toHaveBeenCalledOnce();
  });

  it("lists saved scans with dataset category", () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));

    renderHistory();

    expect(screen.getByText("Alternator")).toBeInTheDocument();
    expect(screen.getByText("AI estimate: high")).toBeInTheDocument();
    expect(screen.getByText("Needs review")).toBeInTheDocument();
    const scanLink = screen.getByRole("link", { name: /Alternator/ });
    expect(scanLink).toHaveAttribute("href", "/result/lookup-1");
    expect(scanLink).toHaveTextContent("electrical");
    expect(screen.getByText("1/1 saved scans")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export JSON" })).toBeInTheDocument();
  });

  it("finds and reopens the right scan by vehicle and part across separate fields", async () => {
    const civic = { ...lookup, vehicleContext: { year: "2015", make: "Honda", model: "Civic" } };
    const accord = { ...lookup, id: "lookup-accord", vehicleContext: { year: "2015", make: "Honda", model: "Accord" } };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([civic, accord]));
    render(
      <MemoryRouter initialEntries={["/history"]}>
        <Routes>
          <Route path="/history" element={<History />} />
          <Route path="/result/:id" element={<NavigationLookup />} />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText("Search saved scans"), "CIVIC  alternator 2015");
    expect(screen.getByText("1/2 saved scans")).toBeInTheDocument();
    expect(screen.queryByText("2015 Honda Accord")).not.toBeInTheDocument();
    const card = screen.getByRole("link", { name: /Alternator.*2015 Honda Civic/ });
    await userEvent.click(card);
    expect(JSON.parse(screen.getByTestId("navigation-lookup").textContent!)).toMatchObject({
      id: civic.id, frame: civic.frame, vehicleContext: civic.vehicleContext,
    });
  });

  it("reopens a single saved part conversation by words from a previous reply", async () => {
    const thread = { ...lookup, chatHistory: [{
      id: "turn1", timestamp: lookup.createdAt, role: "assistant", content: "Inspect the copper winding."
    }] };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([thread, bodyLookup]));
    renderHistory();
    await userEvent.click(await screen.findByRole("link", { name: "Chats" }));
    expect(screen.queryByText("Rear bumper")).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Search chats" }), "copper winding");
    expect(screen.getByRole("link", { name: /Continue chat about Alternator/ })).toHaveAttribute("href", "/result/lookup-1/chat");
    expect(screen.getByText("Inspect the copper winding.")).toBeInTheDocument();
  });

  it.each([false, true])("finds a conversation started on another device (pending local message: %s)", async (withPending) => {
    const reply = { id: "remote", role: "assistant" as const, content: "Look for the voltage regulator.", timestamp: lookup.createdAt };
    const pending = { id: "local", role: "user" as const, content: "I have another question.", timestamp: "2026-05-17T00:00:00.000Z" };
    const localLookup = { ...lookup, notes: "Keep this device note", chatHistory: withPending ? [pending] : [] };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([localLookup]));
    readCloudLookupsMock.mockResolvedValue({ ok: true, value: [{ ...lookup, chatHistory: [reply] }] });
    render(
      <MemoryRouter initialEntries={["/history?view=chats"]}>
        <Routes>
          <Route path="/history" element={<History />} />
          <Route path="/result/:id/chat" element={<NavigationConversation />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText(withPending ? pending.content : reply.content);
    await userEvent.type(screen.getByRole("textbox", { name: "Search chats" }), "voltage regulator");
    await userEvent.click(screen.getByRole("link", { name: "Continue chat about Alternator" }));
    expect(JSON.parse(screen.getByTestId("navigation-conversation").textContent!)).toEqual({
      accountId: "test-user", cloudChatLookupId: lookup.id,
    });
    expect(getLookups()[0]).toMatchObject({ notes: localLookup.notes, chatHistory: localLookup.chatHistory });
  });

  it("filters saved scans by search, category, review status, and rating", async () => {
    const inspected = { ...lookup, inspection: { ...emptyPartInspection, confirmedPartName: "Generator assembly", partNumber: "ALT-1042", identityEvidence: "Stamped label", inspectorName: "Pat", inspectedAt: "2026-09-20T12:00:00Z" } };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([inspected, bodyLookup]));

    renderHistory();

    await userEvent.type(screen.getByLabelText("Search saved scans"), "bumper");
    expect(screen.getByText("Rear bumper")).toBeInTheDocument();
    expect(screen.queryByText("Alternator")).not.toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Search saved scans"));
    await userEvent.selectOptions(screen.getByLabelText("Filter category"), "electrical");
    expect(screen.getByText("Alternator")).toBeInTheDocument();
    expect(screen.queryByText("Rear bumper")).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Search saved scans"), "no such part");
    await userEvent.selectOptions(screen.getByLabelText("Filter category"), "body");
    await userEvent.selectOptions(screen.getByLabelText("Filter review status"), "user_corrected");
    await userEvent.selectOptions(screen.getByLabelText("Filter rating"), "down");
    await userEvent.click(screen.getByRole("checkbox", { name: "Unresolved identities only" }));
    expect(screen.getByText("No scans match")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("2/2 saved scans")).toBeInTheDocument();
    expect(screen.getByLabelText("Search saved scans")).toHaveValue("");
    expect(screen.getByLabelText("Filter category")).toHaveValue("all");
    expect(screen.getByLabelText("Filter review status")).toHaveValue("all");
    expect(screen.getByLabelText("Filter rating")).toHaveValue("all");
    expect(screen.getByRole("checkbox", { name: "Unresolved identities only" })).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Search saved scans"), "alt-1042");
    expect(screen.getByText("Alternator")).toBeInTheDocument();
    expect(screen.queryByText("Rear bumper")).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Search saved scans"));
    await userEvent.type(screen.getByLabelText("Search saved scans"), "generator assembly");
    expect(screen.getByText("Alternator")).toBeInTheDocument();
    expect(screen.queryByText("Rear bumper")).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Filter category"), "all");
    await userEvent.clear(screen.getByLabelText("Search saved scans"));
    await userEvent.selectOptions(screen.getByLabelText("Filter review status"), "user_corrected");
    expect(screen.getByText("Rear bumper")).toBeInTheDocument();
    expect(screen.queryByText("Alternator")).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Filter review status"), "all");
    await userEvent.selectOptions(screen.getByLabelText("Filter rating"), "up");
    expect(screen.getByText("Alternator")).toBeInTheDocument();
    expect(screen.queryByText("Rear bumper")).not.toBeInTheDocument();
  });

  it("loads cloud-backed scans", async () => {
    readCloudLookupsMock.mockResolvedValue({
      ok: true,
      value: [lookup],
    });

    renderHistory();

    expect(await screen.findByText("Alternator")).toBeInTheDocument();
    expect(screen.getByText("1/1 saved scans")).toBeInTheDocument();
  });

  it("filters unresolved identities independently of helpfulness and training labels", async () => {
    const uncertain = { ...lookup, id: "uncertain", result: { ...lookup.result!, partName: "Uncertain alternator", confidence: "low" } };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup, uncertain, bodyLookup]));
    renderHistory();
    await userEvent.click(screen.getByRole("checkbox", { name: "Unresolved identities only" }));
    expect(screen.getByText("Uncertain alternator")).toBeInTheDocument();
    expect(screen.getByText("Rear bumper")).toBeInTheDocument();
    expect(screen.queryByText("Alternator")).not.toBeInTheDocument();
    expect(screen.getByText("2/3 saved scans")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Unresolved identities only" }));
    expect(screen.getByText("Alternator")).toBeInTheDocument();
  });

  it.each([
    [undefined, "2026-09-20T12:00:00.000Z", "Remote reviewer"],
    ["2026-09-19T12:00:00.000Z", "2026-09-20T12:00:00.000Z", "Remote reviewer"],
    ["2026-09-20T12:00:00.000Z", undefined, "Local reviewer"],
    ["2026-09-20T12:00:00.000Z", "2026-09-19T12:00:00.000Z", "Local reviewer"],
  ])("navigates with the latest inspection while preserving local image (%s / %s)", async (localTime, remoteTime, reviewer) => {
    const local = { ...lookup, inspection: localTime
      ? { ...emptyPartInspection, inspectorName: "Local reviewer", inspectedAt: localTime } : undefined };
    const remote = { ...lookup, frame: { ...lookup.frame, imageBase64: "https://example.test/signed.jpg" }, inspection: remoteTime
      ? { ...emptyPartInspection, inspectorName: "Remote reviewer", inspectedAt: remoteTime } : undefined };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    readCloudLookupsMock.mockResolvedValue({ ok: true, value: [remote, bodyLookup] });
    render(
      <MemoryRouter initialEntries={["/history"]}>
        <Routes>
          <Route path="/history" element={<History />} />
          <Route path="/result/:id" element={<NavigationLookup />} />
        </Routes>
      </MemoryRouter>,
    );
    // The second row only arrives with the cloud response, so the merge has completed.
    await screen.findByText("Rear bumper");
    await userEvent.click(screen.getByRole("link", { name: /Alternator/ }));
    const savedLookup = JSON.parse(screen.getByTestId("navigation-lookup").textContent!);
    expect(savedLookup.inspection.inspectorName).toBe(reviewer);
    expect(savedLookup.frame.imageBase64).toBe(lookup.frame.imageBase64);
    expect(savedLookup.id).toBe(lookup.id);
  });

  it.each([
    "https://example.test/part.jpg?token=expired",
    "/brand/deepspec-logo.webp",
  ])("recovers a cached cloud photo without losing device edits (%s)", async (cachedImage) => {
    const inspection = { ...emptyPartInspection, inspectorName: "Local reviewer", inspectedAt: "2026-09-20T12:00:00.000Z" };
    const local = { ...lookup, frame: { ...lookup.frame, imageBase64: cachedImage }, notes: "Receiving notes", correction: "Generator assembly", inspection };
    const remote = { ...lookup, frame: { imageBase64: "https://example.test/part.jpg?token=fresh", capturedAt: "2026-09-19T12:00:00.000Z" } };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    let complete!: (value: Awaited<ReturnType<typeof readCloudLookups>>) => void;
    readCloudLookupsMock.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    render(
      <MemoryRouter initialEntries={["/history"]}>
        <Routes>
          <Route path="/history" element={<History />} />
          <Route path="/result/:id" element={<NavigationLookup />} />
        </Routes>
      </MemoryRouter>,
    );
    const card = screen.getByRole("link", { name: /Alternator/ });
    fireEvent.error(card.querySelector("img")!);
    expect(screen.getByRole("img", { name: "Photo unavailable" })).toBeInTheDocument();
    await act(async () => { complete({ ok: true, value: [remote] }); });
    expect(card.querySelector("img")).toHaveAttribute("src", remote.frame.imageBase64);
    await userEvent.click(card);
    const savedLookup = JSON.parse(screen.getByTestId("navigation-lookup").textContent!);
    expect(savedLookup).toMatchObject({
      id: local.id, notes: local.notes, correction: local.correction, rating: local.rating, inspection,
      frame: { imageBase64: remote.frame.imageBase64, capturedAt: local.frame.capturedAt },
    });
    expect(JSON.parse(localStorage.getItem(accountStorageKey(LOOKUPS_STORAGE_KEY))!)).toEqual([local]);
  });

  it("keeps the cached photo when cloud signing only returns the fallback image", async () => {
    const local = { ...lookup, frame: { ...lookup.frame, imageBase64: "https://example.test/cached.jpg" } };
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([local]));
    readCloudLookupsMock.mockResolvedValue({ ok: true, value: [{ ...lookup, frame: { ...lookup.frame, imageBase64: "/brand/deepspec-logo.webp" } }, bodyLookup] });
    renderHistory();
    await screen.findByText("Rear bumper");
    expect(screen.getByRole("link", { name: /Alternator/ }).querySelector("img")).toHaveAttribute("src", local.frame.imageBase64);
  });

  it("does not warn about the on-device cap just because cloud history is long", async () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify([lookup]));
    readCloudLookupsMock.mockResolvedValue({
      ok: true,
      value: makeLookups(MAX_SAVED_LOOKUPS + 10, "cloud"),
    });

    renderHistory();

    const total = MAX_SAVED_LOOKUPS + 11;
    expect(await screen.findByText(`${total}/${total} saved scans`)).toBeInTheDocument();
    expect(screen.queryByText(/Device limit reached/i)).not.toBeInTheDocument();
  });

  it("warns when the on-device store itself is full", () => {
    localStorage.setItem(accountStorageKey(LOOKUPS_STORAGE_KEY), JSON.stringify(makeLookups(MAX_SAVED_LOOKUPS, "local")));

    renderHistory();

    expect(screen.getByText(/Device limit reached \(50 scans\)/)).toBeInTheDocument();
  });
});

function renderHistory() {
  render(
    <MemoryRouter initialEntries={["/history"]}>
      <Routes>
        <Route path="/history" element={<History />} />
      </Routes>
    </MemoryRouter>,
  );
}

function NavigationLookup() {
  const location = useLocation();
  return <pre data-testid="navigation-lookup">{JSON.stringify(location.state.savedLookup)}</pre>;
}

function NavigationConversation() {
  const location = useLocation();
  return <pre data-testid="navigation-conversation">{JSON.stringify(location.state)}</pre>;
}

function makeLookups(count: number, prefix: string): Lookup[] {
  return Array.from({ length: count }, (_, index) => ({
    ...lookup,
    id: `${prefix}-${index}`,
    createdAt: new Date(Date.UTC(2026, 4, 1, 0, index)).toISOString(),
  }));
}
