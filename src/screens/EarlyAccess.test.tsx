import { accountStorageKey, setActiveAccount } from "../lib/accountScope";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, vi } from "vitest";
import EarlyAccess from "./EarlyAccess";
import { ENGAGEMENT_STORAGE_KEY } from "../services/engagement";
import * as cloudSync from "../services/cloudSync";
import * as auth from "../services/auth";
import { createLookup } from "../services/storage";
import { getEngagementData } from "../services/engagement";


describe("EarlyAccess", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("shows the business experiment page", () => {
    renderEarlyAccess();

    expect(screen.getByRole("heading", { name: "Early access" })).toBeInTheDocument();
    expect(screen.getByText("The visual layer for parts")).toBeInTheDocument();
    expect(screen.getByText("Off")).toBeInTheDocument();
    expect(screen.getByText("Your scans are saved on this device. Cloud sync is off for this build.")).toBeInTheDocument();
  });


  it("saves waitlist and feedback entries locally", async () => {
    renderEarlyAccess();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "tester@example.com" } });
    fireEvent.change(screen.getByLabelText("What should Deep Spec solve?"), {
      target: { value: "Help me understand used-car leaks." },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save waitlist entry" }));

    expect(await screen.findByText("Saved on this device. Cloud sync is off for this build.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Feedback"), {
      target: { value: "I would pay for scan reports I can send to a mechanic." },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save feedback" }));

    expect(await screen.findByText("Feedback saved on this device. Cloud sync is off for this build.")).toBeInTheDocument();

    const savedData = JSON.parse(localStorage.getItem(accountStorageKey(ENGAGEMENT_STORAGE_KEY)) ?? "{}");
    expect(savedData.waitlist).toHaveLength(1);
    expect(savedData.feedback).toHaveLength(1);
  });

  it.each([false, true])("syncs voluntary submissions when configured (guest %s)", async (guest) => {
    setActiveAccount("submitter", guest);
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const waitlistSync = vi.spyOn(cloudSync, "syncWaitlistSignupToCloud").mockResolvedValue({ ok: true, message: "Waitlist entry synced." });
    const feedbackSync = vi.spyOn(cloudSync, "syncFeedbackToCloud").mockResolvedValue({ ok: true, message: "Feedback synced." });
    renderEarlyAccess();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "tester@example.com" } });
    fireEvent.change(screen.getByLabelText("What should Deep Spec solve?"), {
      target: { value: "Help me understand used-car leaks." },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save waitlist entry" }));

    expect(await screen.findByText("Saved on this device and synced to cloud.")).toBeInTheDocument();
    expect(waitlistSync).toHaveBeenCalledWith(expect.objectContaining({ email: "tester@example.com" }));

    fireEvent.change(screen.getByLabelText("Feedback"), {
      target: { value: "I would pay for scan reports I can send to a mechanic." },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save feedback" }));

    expect(await screen.findByText("Feedback saved on this device. Feedback synced.")).toBeInTheDocument();
    expect(feedbackSync).toHaveBeenCalledWith(expect.objectContaining({ message: "I would pay for scan reports I can send to a mechanic." }));
  });

  it("prevents a second signup during sync and keeps the local entry if delivery is interrupted", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    let finish!: () => void;
    const pending = new Promise<cloudSync.CloudSyncResult>((_, reject) => {
      finish = () => reject(new Error("Offline"));
    });
    const sync = vi.spyOn(cloudSync, "syncWaitlistSignupToCloud").mockReturnValue(pending);
    renderEarlyAccess();
    const button = screen.getByRole("button", { name: "Save waitlist entry" });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "qa@example.invalid" } });
    fireEvent.change(screen.getByLabelText("What should Deep Spec solve?"), { target: { value: "Identify connectors." } });
    fireEvent.submit(button.closest("form")!);
    expect(button).toBeDisabled();
    fireEvent.submit(button.closest("form")!);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Saved on this device. Syncing.");
    await act(async () => { finish(); });
    expect(button).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Cloud delivery could not be confirmed.");
    expect(getEngagementData().waitlist).toHaveLength(1);
  });

  it.each(["waitlist", "feedback"] as const)("releases the %s form when the insert never settles", async (form) => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const abortSignal = vi.fn().mockReturnThis();
    const insert = vi.fn(() => Object.assign(new Promise<never>(() => {}), { abortSignal }));
    vi.spyOn(auth, "getAuthClient").mockResolvedValue({ from: () => ({ insert }) } as unknown as Awaited<ReturnType<typeof auth.getAuthClient>>);
    renderEarlyAccess();
    const waitlist = form === "waitlist";
    const button = screen.getByRole("button", { name: waitlist ? "Save waitlist entry" : "Save feedback" });
    if (waitlist) fireEvent.change(screen.getByLabelText("Email"), { target: { value: "qa@example.invalid" } });
    fireEvent.change(screen.getByLabelText(waitlist ? "What should Deep Spec solve?" : "Feedback"), { target: { value: "Identify connectors." } });
    vi.useFakeTimers();
    try {
      fireEvent.submit(button.closest("form")!);
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(button).toBeDisabled();
      expect(insert).toHaveBeenCalledOnce();
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      expect(button).toBeEnabled();
      expect(screen.getByRole("status")).toHaveTextContent(/saved on this device.*not be confirmed/i);
      expect(getEngagementData()[form]).toHaveLength(1);
      expect(abortSignal.mock.calls[0][0].aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps local Early Access data when cloud sync fails", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    vi.spyOn(cloudSync, "syncWaitlistSignupToCloud").mockResolvedValue({ ok: false, message: "Cloud sync failed: network unavailable" });
    renderEarlyAccess();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "tester@example.com" } });
    fireEvent.change(screen.getByLabelText("What should Deep Spec solve?"), {
      target: { value: "Help me understand used-car leaks." },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save waitlist entry" }));

    expect(await screen.findByText("Saved on this device. Cloud sync failed: network unavailable")).toBeInTheDocument();
    const savedData = JSON.parse(localStorage.getItem(accountStorageKey(ENGAGEMENT_STORAGE_KEY)) ?? "{}");
    expect(savedData.waitlist).toHaveLength(1);
  });

  it("shows when an opted-in report's scan context was sent as text without a cloud link", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    vi.spyOn(cloudSync, "syncFeedbackToCloud").mockResolvedValue({ ok: true, message: "Feedback synced. Scan context is included as text; this scan is not linked to a cloud record." });
    renderEarlyAccess();
    fireEvent.change(screen.getByLabelText("Feedback"), { target: { value: "The scan picked the wrong part." } });
    await userEvent.click(screen.getByRole("button", { name: "Save feedback" }));
    expect(await screen.findByText(/Feedback saved on this device\. Feedback synced\. Scan context is included as text/)).toBeInTheDocument();
  });

  it("submits a specific AR report with no required notes and no attached context by default", async () => {
    const saved = createLookup({ frame: { imageBase64: "private-image", capturedAt: new Date().toISOString() } });
    if (!saved.value) throw new Error("fixture save failed");
    renderEarlyAccess(`/early-access?scan=${saved.value.id}`);
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    await userEvent.selectOptions(screen.getByLabelText("What went wrong?"), "ar_jitter");
    await userEvent.click(screen.getByRole("button", { name: "Save feedback" }));
    expect(getEngagementData().feedback[0]).toMatchObject({ issue: "ar_jitter", category: "scanner" });
    expect(getEngagementData().feedback[0].context).toBeUndefined();
  });

  it("attaches only an explicitly selected, locally owned scan context", async () => {
    const saved = createLookup({ frame: { imageBase64: "private-image", capturedAt: new Date().toISOString() } });
    if (!saved.value) throw new Error("fixture save failed");
    renderEarlyAccess(`/early-access?scan=${saved.value.id}`);
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.selectOptions(screen.getByLabelText("What went wrong?"), "wrong_part");
    await userEvent.click(screen.getByRole("button", { name: "Save feedback" }));
    expect(getEngagementData().feedback[0].context).toEqual({ scanId: saved.value.id, predictedPart: "" });
  });

  it("does not expose a scan context for an unknown scan ID", () => {
    renderEarlyAccess("/early-access?scan=someone-elses-scan");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("blocks duplicate submits while cloud delivery is pending and preserves a failed report locally", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    let finish!: (result: { ok: boolean; message: string }) => void;
    const sync = vi.spyOn(cloudSync, "syncFeedbackToCloud").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    renderEarlyAccess();
    await userEvent.selectOptions(screen.getByLabelText("What went wrong?"), "bug");
    await userEvent.click(screen.getByRole("button", { name: "Save feedback" }));
    const pendingButton = screen.getByRole("button", { name: "Sending feedback…" });
    expect(pendingButton).toBeDisabled();
    fireEvent.submit(pendingButton.closest("form")!);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(getEngagementData().feedback).toHaveLength(1);
    await act(async () => finish({ ok: false, message: "Cloud unavailable." }));
    expect(screen.getByRole("status")).toHaveTextContent("Feedback saved on this device. Cloud unavailable.");
    expect(screen.getByRole("button", { name: "Save feedback" })).toBeEnabled();
  });
});

function renderEarlyAccess(path = "/early-access") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/early-access" element={<EarlyAccess />} />
      </Routes>
    </MemoryRouter>,
  );
}
