import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BrandLockup } from "../components/BrandLockup";
import Button from "../components/ui/Button";
import ScanThumb from "../components/ui/ScanThumb";
import { signOut } from "../services/auth";
import { readCloudLookups } from "../services/cloudHistory";
import { syncLookupToCloud } from "../services/cloudSync";
import { isCloudSyncEnabled } from "../services/cloudSyncPolicy";
import { getScanQualityMetrics, type ScanQualityFailureReason, type ScanQualityMetrics } from "../services/scanQualityMetrics";
import { DEVICE_SCAN_LIMIT_MESSAGE, MAX_SAVED_LOOKUPS, detectLegacyScans, importLegacyScans, deleteLookup, getLookup, readLookups, saveExistingLookup, scanStateFromLookup, subscribeToLookupChanges } from "../services/storage";
import { getTrainingReadiness } from "../services/trainingReadiness";
import { getLocalDateStamp } from "../lib/utils";
import { withLatestInspection } from "../lib/partInspection";
import { mergeCloudLookup, withMergedChatHistory } from "../lib/lookupMerge";
import { safeChatContent, withSafeGuidance } from "../lib/safetyGuidance";
import { getIntakeReview } from "../lib/intakeReview";
import { getAccountScope, isAccountScopeCurrent, withAccountRouteState } from "../lib/accountScope";
import { SCAN_CATEGORIES, type Lookup, type Rating, type ScanCategory, type TrainingStatus } from "../types";

export default function History() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const chatsOnly = searchParams.get("view") === "chats";
  const cloudSyncEnabled = isCloudSyncEnabled();
  const [mountedScope] = useState(getAccountScope);
  // The on-device cap counts what this device stores, not the merged list that also holds cloud scans.
  const [legacyRead, setLegacyRead] = useState(detectLegacyScans);
  const [legacyOwnerConfirmed, setLegacyOwnerConfirmed] = useState(false);
  const [deviceRead, setDeviceRead] = useState(readLookups);
  const deviceLookups = deviceRead.value;
  const [cloudLookups, setCloudLookups] = useState<Lookup[]>([]);
  const cloudConversationIds = useMemo(() => new Set(cloudLookups.filter((lookup) => lookup.chatHistory.length).map((lookup) => lookup.id)), [cloudLookups]);
  const [cloudHistoryState, setCloudHistoryState] = useState<"loading" | "ready" | "error">(cloudSyncEnabled ? "loading" : "ready");
  const cloudHistoryRequest = useRef(0);
  const isMounted = useRef(false);
  const lookups = useMemo(() => mergeLookups(deviceLookups, cloudLookups), [deviceLookups, cloudLookups]);
  const folderLookups = useMemo(() => chatsOnly
    ? lookups.filter((lookup) => lookup.result && lookup.chatHistory.length).sort((left, right) =>
        getTimestamp(right.chatHistory[right.chatHistory.length - 1].timestamp) - getTimestamp(left.chatHistory[left.chatHistory.length - 1].timestamp))
    : lookups, [chatsOnly, lookups]);
  const retryPending = useRef(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [query, setQuery] = useState("");
  const qualityMetrics = useMemo(() => getScanQualityMetrics(), []);

  const loadCloudHistory = useCallback(async () => {
    if (!cloudSyncEnabled || !isMounted.current || !isAccountScopeCurrent(mountedScope)) return;
    const requestId = ++cloudHistoryRequest.current;

    try {
      const result = await readCloudLookups();
      if (!isMounted.current || requestId !== cloudHistoryRequest.current || !isAccountScopeCurrent(mountedScope)) return;
      if (!result.ok) {
        setCloudHistoryState("error");
        return;
      }

      setCloudLookups(result.value);
      setCloudHistoryState("ready");
    } catch {
      if (isMounted.current && requestId === cloudHistoryRequest.current && isAccountScopeCurrent(mountedScope)) {
        setCloudHistoryState("error");
      }
    }
  }, [mountedScope, cloudSyncEnabled]);

  useEffect(() => {
    isMounted.current = true;
    const requestId = ++cloudHistoryRequest.current;
    if (cloudSyncEnabled) void readCloudLookups()
      .then((result) => {
        if (!isMounted.current || requestId !== cloudHistoryRequest.current || !isAccountScopeCurrent(mountedScope)) return;
        if (!result.ok) {
          setCloudHistoryState("error");
          return;
        }

        setCloudLookups(result.value);
        setCloudHistoryState("ready");
      })
      .catch(() => {
        if (isMounted.current && requestId === cloudHistoryRequest.current && isAccountScopeCurrent(mountedScope)) {
          setCloudHistoryState("error");
        }
      });

    return () => {
      isMounted.current = false;
      cloudHistoryRequest.current += 1;
    };
  }, [loadCloudHistory, mountedScope, cloudSyncEnabled]);

  useEffect(() => {
    if (!isAccountScopeCurrent(mountedScope)) return;
    return subscribeToLookupChanges(() => {
      if (isAccountScopeCurrent(mountedScope)) setDeviceRead(readLookups());
    });
  }, [mountedScope]);

  async function retryCloudSave(id: string) {
    if (!cloudSyncEnabled || retryPending.current || !isAccountScopeCurrent(mountedScope)) return;
    let current = getLookup(id);
    if (!current) return;
    const remote = cloudLookups.find((lookup) => lookup.id === id);
    const withKnownInspection = remote ? withLatestInspection(current, remote) : current;
    if (withKnownInspection !== current) {
      const preserved = saveExistingLookup(withKnownInspection);
      if (!preserved.ok) { setStorageMessage(`Cloud save stopped to protect the newer inspection. ${preserved.message}`); return; }
      current = preserved.value;
    }
    retryPending.current = true;
    setRetryingId(id);
    setStorageMessage(null);
    try {
      const result = await syncLookupToCloud(current);
      if (!isAccountScopeCurrent(mountedScope)) return;
      const latest = getLookup(id);
      setStorageMessage(result.ok && latest?.cloudSave?.status !== "acknowledged"
        ? "The cloud accepted the request, but these device changes are not confirmed. Check the saved record before retrying."
        : result.message);
      setDeviceRead(readLookups());
    } catch {
      if (isAccountScopeCurrent(mountedScope)) setStorageMessage("Cloud save could not be confirmed. Your device record is retained; retry when connected.");
    } finally {
      retryPending.current = false;
      if (isAccountScopeCurrent(mountedScope)) setRetryingId(null);
    }
  }

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await signOut();
      navigate("/auth", { replace: true });
    } catch {
      setIsSigningOut(false);
    }
  }

  function removeDeviceRecord(lookup: Lookup) {
    if (!isAccountScopeCurrent(mountedScope)) return;
    const title = lookup.result?.partName ?? "this scan";
    if (!window.confirm(`Remove the stored scan copy of ${title}? Export first if you need a backup. Human measurement, repair and follow-up history is kept separately on this device and will reappear when the same scan is reopened. Cloud records are not deleted. Open pages or cached previews may still show this scan.`)) return;
    if (!isAccountScopeCurrent(mountedScope)) return;
    const removed = deleteLookup(lookup.id);
    if (!removed.ok) { setStorageMessage(`Removal failed. ${removed.message}`); return; }
    setDeviceRead(readLookups());
    setStorageMessage("Stored scan copy removed. Human measurement, repair and follow-up history is retained separately on this device. Cloud records are not deleted; cloud history and open views may still show this scan.");
  }

  const [categoryFilter, setCategoryFilter] = useState<ScanCategory | "all">("all");
  const [reviewFilter, setReviewFilter] = useState<TrainingStatus | "error" | "all">("all");
  const [ratingFilter, setRatingFilter] = useState<Exclude<Rating, null> | "unrated" | "all">("all");
  const [unresolvedOnly, setUnresolvedOnly] = useState(false);
  const hasActiveFilters = Boolean(query || categoryFilter !== "all" || reviewFilter !== "all" || ratingFilter !== "all" || unresolvedOnly);
  function clearFilters() {
    setQuery("");
    setCategoryFilter("all");
    setReviewFilter("all");
    setRatingFilter("all");
    setUnresolvedOnly(false);
  }
  const filteredLookups = useMemo(
    () =>
      folderLookups.filter(
        (lookup) =>
          matchesQuery(lookup, query) &&
          matchesCategory(lookup, categoryFilter) &&
          matchesReviewStatus(lookup, reviewFilter) &&
          matchesRating(lookup, ratingFilter),
      ).filter((lookup) => !unresolvedOnly || getIntakeReview(lookup).status === "unresolved"),
    [categoryFilter, folderLookups, query, ratingFilter, reviewFilter, unresolvedOnly],
  );

  return (
    <main className="ds-history-page min-h-dvh px-4 pb-8 pt-[max(18px,env(safe-area-inset-top))] text-[var(--ds-fg-1)]">
      <div className="mx-auto w-full max-w-2xl">
        <header className="ds-history-header">
          <div className="min-w-0">
            <BrandLockup />
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-[var(--ds-fg-1)]">{chatsOnly ? "Saved chats" : "Saved scans"}</h1>
            <nav aria-label="Library folders" className="mt-3 flex gap-4 text-sm font-bold">
              <Link to="/history" aria-current={!chatsOnly ? "page" : undefined} className="py-2 aria-[current=page]:underline">All scans</Link>
              <Link to="/history?view=chats" aria-current={chatsOnly ? "page" : undefined} className="py-2 aria-[current=page]:underline">Chats</Link>
            </nav>
          </div>
          <nav className="ds-history-nav" aria-label="Saved scans navigation">
            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="rounded-full bg-[var(--ds-elevated)] px-4 py-2 text-sm font-bold text-[var(--ds-fg-2)] shadow-sm ring-1 ring-[var(--ds-border)] disabled:opacity-60"
            >
              {isSigningOut ? "Signing out..." : "Sign out"}
            </button>
            <Link to="/early-access" className="rounded-full bg-[var(--ds-elevated)] px-4 py-2 text-sm font-bold text-[var(--ds-fg-2)] shadow-sm ring-1 ring-[var(--ds-border)]">
              Join
            </Link>
            <Link to="/shop" className="rounded-full bg-[var(--ds-elevated)] px-4 py-2 text-sm font-bold text-[var(--ds-fg-2)] shadow-sm ring-1 ring-[var(--ds-border)]">
              Shop
            </Link>
            <Link to="/scan" className="rounded-full bg-[var(--ds-accent)] px-4 py-2 text-sm font-bold text-white shadow-sm">
              Scan
            </Link>
          </nav>
        </header>

        {!cloudSyncEnabled ? <p role="status" className="mt-4 text-sm text-[var(--ds-fg-3)]">Cloud sync is off. Showing scans saved on this device.</p> : null}
        <details className="ds-quality-details">
          <summary>Scan quality insights <span>{qualityMetrics.attempts} attempts</span></summary>
          <ScanQualityMetricsPanel metrics={qualityMetrics} />
        </details>
        {storageMessage ? <p role="status" className="mt-4 rounded-2xl bg-[var(--ds-elevated)] p-4 text-sm text-[var(--ds-fg-2)]">{storageMessage}</p> : null}
        {cloudHistoryState === "loading" ? (
          <p role="status" className="mt-4 text-sm font-semibold text-[var(--ds-fg-3)]">Loading cloud history...</p>
        ) : null}
        {cloudHistoryState === "error" ? (
          <section role="alert" aria-label="Cloud history unavailable" className="mt-4 rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-elevated)] p-4 text-sm">
            <p className="font-bold">Cloud history could not load.</p>
            <p className="mt-2 text-[var(--ds-fg-3)]">Scans saved on this device are still available.</p>
            <button type="button" className="mt-3 rounded-full px-3 py-2 font-bold underline" onClick={() => {
              if (!isAccountScopeCurrent(mountedScope)) return;
              setCloudHistoryState("loading");
              void loadCloudHistory();
            }}>Retry cloud history</button>
          </section>
        ) : null}
        {!deviceRead.ok ? (
          <section role="alert" className="mt-4 rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-elevated)] p-4 text-sm">
            <p>{deviceRead.message}</p>
            {cloudLookups.length > 0 ? <p className="mt-2">Cloud records shown below may not include your latest device changes. Export includes only the records shown.</p> : null}
            <button type="button" className="mt-3 rounded-full px-3 py-2 font-bold underline" onClick={() => {
              if (isAccountScopeCurrent(mountedScope)) setDeviceRead(readLookups());
            }}>Retry reading saved scans</button>
          </section>
        ) : null}
        {!legacyRead.ok ? <p role="alert">{legacyRead.message}</p> : legacyRead.value ? (
          <section aria-label="Older device scan recovery" className="mt-4 rounded-2xl bg-[var(--ds-elevated)] p-4 text-sm text-[var(--ds-fg-2)]">
            <h2 className="font-bold">Recover older device scans</h2>
            <p className="mt-2">These records were saved before accounts were separated. Their owner is unknown. Import only if every scan belongs to you. Recovery stays on this device; the originals remain as a backup.</p>
            {!legacyRead.value.importable ? <p className="mt-2">The older records are damaged, empty, or unsupported. Download a backup to get help recovering them.</p> : null}
            <label className="mt-3 flex gap-2">
              <input type="checkbox" checked={legacyOwnerConfirmed} onChange={(event) => setLegacyOwnerConfirmed(event.target.checked)} />
              I own all these older scans and want to recover them for this signed-in account.
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="rounded-full px-3 py-2 font-bold underline" disabled={!legacyOwnerConfirmed || !legacyRead.value.importable} onClick={() => {
                if (!legacyRead.value) return;
                const imported = importLegacyScans(legacyRead.value, legacyOwnerConfirmed);
                setStorageMessage(imported.ok ? `Recovered ${imported.value.length} scans on this device. Originals preserved; cloud save requires a separate action.` : imported.message);
                if (isAccountScopeCurrent(mountedScope)) setDeviceRead(readLookups());
                setLegacyOwnerConfirmed(false);
                setLegacyRead(detectLegacyScans());
              }}>Import older scans</button>
              <button type="button" className="rounded-full px-3 py-2 font-bold underline" disabled={!legacyOwnerConfirmed} onClick={() => {
                if (!legacyRead.value || !isAccountScopeCurrent(mountedScope)) return;
                const fresh = detectLegacyScans();
                if (!fresh.ok || !fresh.value) { setStorageMessage("Older scans could not be read. Originals preserved."); return; }
                const blob = new Blob([JSON.stringify({ format: "deepspec-legacy-backup-v1", lookupsRaw: fresh.value.raw, chatsRaw: fresh.value.chats }, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement("a");
                anchor.href = url;
                anchor.download = `deepspec-older-scans-${getLocalDateStamp()}.json`;
                anchor.click();
                URL.revokeObjectURL(url);
                setStorageMessage("Backup download requested. Check the downloaded file; originals are still preserved on this device.");
              }}>Download older scans backup</button>
              <button type="button" className="rounded-full px-3 py-2 font-bold underline" onClick={() => {
                setLegacyOwnerConfirmed(false);
                setStorageMessage("Recovery cancelled. Older device scans are unchanged.");
              }}>Cancel recovery</button>
            </div>
          </section>
        ) : null}

        {lookups.length > 0 ? (
          <section className="mt-5 rounded-[24px] border border-[var(--ds-border)] bg-[var(--ds-elevated)] p-4 shadow-sm">
            <label className="block">
              <span className="sr-only">{chatsOnly ? "Search chats" : "Search saved scans"}</span>
              <input
                className="w-full rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-elevated)] px-3 py-2 text-sm font-semibold text-[var(--ds-fg-1)] outline-none placeholder:text-slate-400 focus:border-[var(--ds-accent)]"
                onChange={(event) => setQuery(event.target.value)}
                placeholder={chatsOnly ? "Search by part, question, or reply" : "Search saved scans"}
                value={query}
              />
            </label>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <FilterSelect label="Filter category" value={categoryFilter} onChange={(value) => setCategoryFilter(value as ScanCategory | "all")}>
                <option value="all">All categories</option>
                {SCAN_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </FilterSelect>
              <FilterSelect label="Filter review status" value={reviewFilter} onChange={(value) => setReviewFilter(value as TrainingStatus | "error" | "all")}>
                <option value="all">All review states</option>
                <option value="raw_unreviewed">Unreviewed</option>
                <option value="user_confirmed">Marked helpful</option>
                <option value="user_corrected">Corrected</option>
                <option value="error">AI errors</option>
              </FilterSelect>
              <FilterSelect label="Filter rating" value={ratingFilter} onChange={(value) => setRatingFilter(value as Exclude<Rating, null> | "unrated" | "all")}>
                <option value="all">All ratings</option>
                <option value="up">Helpful</option>
                <option value="down">Wrong</option>
                <option value="unrated">Unrated</option>
              </FilterSelect>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input type="checkbox" checked={unresolvedOnly} onChange={(event) => setUnresolvedOnly(event.target.checked)} />
                Unresolved identities only
              </label>
              {hasActiveFilters ? <button type="button" onClick={clearFilters} className="shrink-0 rounded-full px-3 py-2 text-xs font-bold text-[#a7cbd4] underline">Clear filters</button> : null}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-xs font-bold text-[var(--ds-fg-3)]">
                {filteredLookups.length}/{folderLookups.length} {chatsOnly ? "chats" : "saved scans"}
              </p>
              <Button type="button" onClick={() => exportLookups(lookups)}>
                Export JSON
              </Button>
            </div>
            {deviceLookups.length >= MAX_SAVED_LOOKUPS ? (
              <p className="mt-2 text-xs font-semibold leading-5 text-[var(--ds-warn-ink)]">
                {DEVICE_SCAN_LIMIT_MESSAGE}
              </p>
            ) : null}
          </section>
        ) : null}

        {filteredLookups.length > 0 ? (
          <div className="mt-6 space-y-3">
            {filteredLookups.map((lookup) => (
              <div key={lookup.id}>
                {chatsOnly ? <ConversationCard lookup={lookup} loadCloudChat={cloudConversationIds.has(lookup.id)} /> : <LookupCard lookup={lookup} />}
                <p className="mt-2 px-3 text-xs font-semibold text-[var(--ds-fg-3)]">{cloudSaveLabel(deviceLookups.find((local) => local.id === lookup.id), cloudSyncEnabled)}</p>
                {!chatsOnly && deviceLookups.some((local) => local.id === lookup.id) ? (
                  <div className="flex flex-wrap gap-2">
                    {cloudSyncEnabled && (lookup.frame.imageBase64.startsWith("data:") || lookup.inspection) ? (
                      <button type="button" disabled={retryingId !== null} className="mt-2 px-3 py-2 text-xs font-semibold text-[var(--ds-fg-3)] underline disabled:opacity-50" aria-label={`Save ${lookup.result?.partName ?? "scan"} to cloud`} onClick={() => void retryCloudSave(lookup.id)}>{retryingId === lookup.id ? "Saving…" : !lookup.frame.imageBase64.startsWith("data:") ? "Save inspection to cloud" : "Save to cloud"}</button>
                    ) : null}
                    <button type="button" disabled={retryingId === lookup.id} className="mt-2 px-3 py-2 text-xs font-semibold text-[var(--ds-fg-3)] underline disabled:opacity-50" aria-label={`Remove ${lookup.result?.partName ?? "scan"} from this device`} onClick={() => removeDeviceRecord(lookup)}>Remove device record</button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : lookups.length > 0 ? (
          <section className="ds-history-empty">
            <p className="text-sm font-bold">{chatsOnly ? folderLookups.length ? "No chats match" : "No saved chats yet" : "No scans match"}</p>
            <p className="mt-2 text-sm leading-6 text-[var(--ds-fg-3)]">{chatsOnly && !folderLookups.length ? "Ask a question from a saved part to start its conversation." : "Clear the filters to see every saved scan."}</p>
          </section>
        ) : cloudHistoryState === "ready" && deviceRead.ok ? (
          <section className="ds-history-empty">
            <div className="ds-empty-symbol" aria-hidden="true">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M10 4H4v6m18-6h6v6M4 22v6h6m18-6v6h-6" /><rect x="10" y="10" width="12" height="12" rx="3" /><path d="M14 16h4m-2-2v4" /></svg>
            </div>
            <p className="text-sm font-bold">No saved scans yet</p>
            <h2 className="mt-2 text-xl font-extrabold tracking-tight">Scan your first part</h2>
            <p className="mt-3 text-sm leading-6 text-[var(--ds-fg-3)]">
              Photo, result, rating, correction, and notes stay on this device.
            </p>
            <Link to="/scan">
              Open scanner
            </Link>
          </section>
        ) : null}
      </div>
    </main>
  );
}

function cloudSaveLabel(local?: Lookup, cloudSyncEnabled = true): string {
  if (!local) return "Loaded from cloud";
  if (!cloudSyncEnabled && local.cloudSave?.status !== "acknowledged") return "Device copy · Cloud sync is off";
  if (!local.cloudSave) return "Device copy · Cloud save not confirmed for these changes";
  if (local.cloudSave.status === "acknowledged") {
    if (local.cloudSave.scope === "chat") return "Conversation saved to cloud · Other changes not confirmed";
    if (local.cloudSave.scope === "scan" && local.cloudSave.shopAssociation) {
      return local.cloudSave.shopAssociation === "private"
        ? "Saved privately to your account · Shop job link is device-only"
        : "Cloud save acknowledged · Linked to cloud shop job";
    }
    return local.cloudSave.scope === "inspection"
      ? "Last inspection save acknowledged · Other changes not confirmed"
      : "Last cloud save acknowledged";
  }
  return local.cloudSave.status === "failed"
    ? "Device copy · Cloud save failed or timed out; retry required"
    : "Device copy · Cloud confirmation unavailable";
}

function ScanQualityMetricsPanel({ metrics }: { metrics: ScanQualityMetrics }) {
  const firstPassRate = formatPercent(metrics.firstPassSuccesses, metrics.attempts);
  const avgAcceptableSeconds = metrics.acceptableScans
    ? `${(metrics.totalTimeToAcceptableMs / metrics.acceptableScans / 1000).toFixed(1)}s`
    : "No data";
  const topFailure = getTopReason(metrics.failuresByReason);
  const retakeCount = sumReasonCounts(metrics.retakesByReason);
  const needsBetterPhoto = sumCameraNeeds(metrics);
  const cameraOutcomeTotal = sumCameraTotals(metrics);
  const needsBetterPhotoRate = formatPercent(needsBetterPhoto, cameraOutcomeTotal);
  const manualCorrectionRate = formatPercent(metrics.manualCorrections, Math.max(metrics.acceptableScans, metrics.manualCorrections));
  const averageTrust = metrics.trustScores.count
    ? `${(metrics.trustScores.total / metrics.trustScores.count).toFixed(1)}/5`
    : "No data";
  const retakeRates = getRetakeRates(metrics);

  return (
    <section className="mt-5 rounded-[24px] border border-[var(--ds-accent-line)] bg-[var(--ds-elevated)] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#a7cbd4]">Scan quality</p>
          <h2 className="mt-1 text-xl font-extrabold tracking-tight">Quality coach metrics</h2>
        </div>
        <span className="rounded-full bg-[var(--ds-accent-soft)] px-3 py-1 text-xs font-black text-[#a7cbd4]">
          {metrics.attempts} attempts
        </span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <MetricTile label="First-pass success" value={firstPassRate} />
        <MetricTile label="Avg. acceptable time" value={avgAcceptableSeconds} />
        <MetricTile label="Retakes" value={`${retakeCount}`} />
        <MetricTile label="Manual correction rate" value={manualCorrectionRate} />
        <MetricTile label="Needs better photo" value={needsBetterPhotoRate} />
        <MetricTile label="Trust score" value={averageTrust} />
      </div>
      {topFailure ? (
        <p className="mt-3 text-sm font-semibold text-[var(--ds-fg-3)]">
          Top blocker: {formatReason(topFailure.reason)} ({topFailure.count}).
        </p>
      ) : (
        <p className="mt-3 text-sm font-semibold text-[var(--ds-fg-3)]">
          No quality issues logged yet.
        </p>
      )}
      {retakeRates.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {retakeRates.map(({ rate, reason }) => (
            <span key={reason} className="rounded-full bg-[var(--ds-surface)] px-3 py-1 text-xs font-bold text-[var(--ds-fg-3)]">
              {formatReason(reason)} retake {rate}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function MetricTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-3">
      <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[var(--ds-fg-3)]">{label}</p>
      <p className="mt-1 text-lg font-extrabold text-[var(--ds-fg-1)]">{value}</p>
    </div>
  );
}

function FilterSelect({
  children,
  label,
  onChange,
  value,
}: {
  children: ReactNode;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <select
        aria-label={label}
        className="w-full rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-elevated)] px-3 py-2 text-sm font-bold text-[var(--ds-fg-2)] outline-none focus:border-[var(--ds-accent)]"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {children}
      </select>
    </label>
  );
}

function getTopReason(counts: Record<ScanQualityFailureReason, number>) {
  return (Object.entries(counts) as [ScanQualityFailureReason, number][])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => ({ reason, count }))[0] ?? null;
}

function sumReasonCounts(counts: Record<ScanQualityFailureReason, number>) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

function sumCameraNeeds(metrics: ScanQualityMetrics) {
  return Object.values(metrics.needsBetterPhotoByCamera).reduce((sum, stats) => sum + stats.needsBetterPhoto, 0);
}

function sumCameraTotals(metrics: ScanQualityMetrics) {
  return Object.values(metrics.needsBetterPhotoByCamera).reduce((sum, stats) => sum + stats.total, 0);
}

function formatPercent(part: number, total: number) {
  return total > 0 ? `${Math.round((part / total) * 100)}%` : "No data";
}

function getRetakeRates(metrics: ScanQualityMetrics) {
  return (Object.keys(metrics.failuresByReason) as ScanQualityFailureReason[])
    .filter((reason) => metrics.failuresByReason[reason] > 0)
    .map((reason) => ({
      rate: formatPercent(metrics.retakesByReason[reason], metrics.failuresByReason[reason]),
      reason,
    }));
}

function formatReason(reason: ScanQualityFailureReason) {
  return reason.replaceAll("_", " ");
}

function ConversationCard({ lookup, loadCloudChat }: { lookup: Lookup; loadCloudChat: boolean }) {
  const message = lookup.chatHistory[lookup.chatHistory.length - 1];
  const partName = lookup.result?.partName ?? "Saved scan";
  const crop = lookup.photos?.find((photo) => photo.id === lookup.selectedPart?.cropPhotoId);
  const preview = message.role === "assistant" && lookup.result && withSafeGuidance(lookup.result).isSafetyCritical
    ? safeChatContent(message.content) : message.content;
  return (
    <Link to={`/result/${lookup.id}/chat`} state={loadCloudChat ? withAccountRouteState({ cloudChatLookupId: lookup.id }) : undefined} aria-label={`Continue chat about ${partName}`} className="flex items-center gap-3 rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-elevated)] p-3">
      <ScanThumb alt="" src={crop?.imageBase64 ?? lookup.frame.imageBase64} className="size-16 shrink-0 rounded-xl object-cover" />
      <div className="min-w-0">
        <h2 className="font-bold">{partName}</h2>
        <p className="mt-1 line-clamp-2 text-sm text-[var(--ds-fg-2)]">{preview}</p>
      </div>
    </Link>
  );
}

function LookupCard({ lookup }: { lookup: Lookup }) {
  const title = lookup.result?.partName ?? (lookup.errorMessage ? "Lookup didn't land" : "Captured frame");
  const vehicle = lookup.vehicleContext;
  const vehicleName = [vehicle?.year, vehicle?.make, vehicle?.model].filter(Boolean).join(" ");
  const createdAt = new Date(lookup.createdAt).toLocaleString();
  const status = getStatusLabel(lookup);
  const readiness = getTrainingReadiness(lookup);

  return (
    <Link
      to={`/result/${lookup.id}`}
      state={withAccountRouteState({ ...scanStateFromLookup(lookup), savedLookup: lookup })}
      className="grid grid-cols-[88px_1fr] gap-3 rounded-[24px] border border-[var(--ds-border)] bg-[var(--ds-elevated)] p-3 text-[var(--ds-fg-1)] shadow-sm transition hover:border-blue-200"
    >
      <ScanThumb
        alt=""
        className="aspect-square w-full rounded-[18px] border border-[var(--ds-border)] bg-[var(--ds-surface)] object-cover"
        src={lookup.frame.imageBase64}
      />
      <div className="min-w-0 py-1">
        <div className="flex items-start justify-between gap-2">
          <h2 className="truncate text-base font-extrabold tracking-tight">{title}</h2>
          {lookup.rating ? <span className="shrink-0 text-xs font-bold text-[var(--ds-fg-3)]">{lookup.rating === "up" ? "Helpful" : "Wrong"}</span> : null}
        </div>
        {vehicleName ? <p className="mt-1 text-sm font-semibold text-[var(--ds-fg-2)]">{vehicleName}</p> : null}
        <p className="mt-1 truncate text-xs font-semibold text-[var(--ds-fg-3)]">{createdAt}</p>
        <p className="mt-3 text-sm font-semibold text-[var(--ds-fg-3)]">{status}</p>
        <p className="mt-2 text-xs font-bold text-[#a7cbd4]">{getIntakeReview(lookup).label}</p>
        {lookup.jobId || lookup.vehicleContext?.technicianName ? (
          <p className="mt-2 truncate text-xs font-bold text-[#a7cbd4]">
            {lookup.vehicleContext?.jobTitle ?? "Shop job"}
            {lookup.vehicleContext?.technicianName ? ` / ${lookup.vehicleContext.technicianName}` : ""}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--ds-fg-3)]">{lookup.scanCategory}</p>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-black ${getReadinessChipClass(readiness.level)}`}>
            {readiness.label}
          </span>
        </div>
      </div>
    </Link>
  );
}

function getReadinessChipClass(level: ReturnType<typeof getTrainingReadiness>["level"]) {
  if (level === "ready") {
    return "bg-[var(--ds-ok-soft)] text-[var(--ds-ok-ink)]";
  }

  if (level === "not_ready") {
    return "bg-[var(--ds-warn-soft)] text-[var(--ds-warn-ink)]";
  }

  return "bg-[var(--ds-accent-soft)] text-[#a7cbd4]";
}

function getStatusLabel(lookup: Lookup) {
  if (lookup.errorMessage) {
    return "Lookup didn't land";
  }

  if (!lookup.result) {
    return "Not analyzed";
  }

  if (lookup.result.safetyTriage === "needs_professional" || lookup.result.isSafetyCritical) {
    return "Safety check needed";
  }

  if (lookup.result.needsBetterPhoto || lookup.result.safetyTriage === "needs_better_photo") {
    return "Reshoot for a cleaner read";
  }

  return `AI estimate: ${lookup.result.confidence}`;
}

function matchesQuery(lookup: Lookup, query: string) {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) {
    return true;
  }

  const searchableText = normalizeText(
    [
      lookup.result?.partName,
      lookup.trainingLabel,
      lookup.correction,
      lookup.inspection?.confirmedPartName,
      lookup.inspection?.partNumber,
      lookup.notes,
      lookup.scanCategory,
      lookup.jobId,
      lookup.orgId,
      lookup.vehicleContext?.bayOrRo,
      lookup.vehicleContext?.customerName,
      lookup.vehicleContext?.jobTitle,
      lookup.vehicleContext?.make,
      lookup.vehicleContext?.model,
      lookup.vehicleContext?.plate,
      lookup.vehicleContext?.symptom,
      lookup.vehicleContext?.technicianName,
      lookup.vehicleContext?.vin,
      lookup.vehicleContext?.year,
      lookup.result?.whatItDoes,
      ...lookup.chatHistory.map((message) => message.content),
      ...(lookup.result?.visibleObservations ?? []),
      ...(lookup.result?.concerns ?? []),
    ].join(" "),
  );
  return normalizedQuery.split(" ").every((term) => searchableText.includes(term));
}

function matchesCategory(lookup: Lookup, categoryFilter: ScanCategory | "all") {
  return categoryFilter === "all" || lookup.scanCategory === categoryFilter;
}

function matchesReviewStatus(lookup: Lookup, reviewFilter: TrainingStatus | "error" | "all") {
  if (reviewFilter === "all") {
    return true;
  }

  if (reviewFilter === "error") {
    return Boolean(lookup.errorMessage);
  }

  return lookup.trainingStatus === reviewFilter;
}

function matchesRating(lookup: Lookup, ratingFilter: Exclude<Rating, null> | "unrated" | "all") {
  if (ratingFilter === "all") {
    return true;
  }

  if (ratingFilter === "unrated") {
    return lookup.rating === null;
  }

  return lookup.rating === ratingFilter;
}

function normalizeText(value: string) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function mergeLookups(localLookups: Lookup[], cloudLookups: Lookup[]) {
  const byId = new Map<string, Lookup>();

  for (const lookup of cloudLookups) {
    byId.set(lookup.id, lookup);
  }

  for (const lookup of localLookups) {
    const remote = byId.get(lookup.id);
    byId.set(lookup.id, remote ? withMergedChatHistory(mergeCloudLookup(lookup, remote), remote.chatHistory) : lookup);
  }

  return [...byId.values()].sort((left, right) => getTimestamp(right.createdAt) - getTimestamp(left.createdAt));
}

function getTimestamp(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function exportLookups(lookups: Lookup[]) {
  const blob = new Blob([`${JSON.stringify(lookups, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `deepspec-saved-scans-${getLocalDateStamp()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
