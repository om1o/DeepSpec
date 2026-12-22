import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Camera,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  History,
  MessageSquare,
  MoreHorizontal,
  RefreshCw,
  Share2,
  SlidersHorizontal,
} from "lucide-react";
import { createAnalysisAttemptId } from "../lib/analysisAttempt";
import { prepareRetryFrame } from "../lib/retryFrame";
import { applyShopFitmentContext } from "../lib/shopFitmentContext";
import { AIServiceError, getAIErrorDetails, getAIErrorMessage, identifyCapturedFrame } from "../services/aiService";
import { readCloudLookup } from "../services/cloudHistory";
import { getCloudSyncStatus, syncAnalysisFailuresToCloud, syncLookupToCloud } from "../services/cloudSync";
import { isCloudSyncEnabled } from "../services/cloudSyncPolicy";
import { correctScanSelection, visualSelectionSourceMatches } from "../lib/visualSelection";
import { ResultScenePartCard } from "../components/result/ResultScenePartCard";
import { sceneSelectionInputs } from "../lib/sceneSelectionInputs";
import { createSceneCropFallbacks } from "../lib/promptableSegmentation";
import { orderSceneObjects } from "../components/result/isolatedPartViewGeometry";
import { IsolatedPartView } from "../components/result/IsolatedPartView";
import { PhotoEvidenceStrip } from "../components/result/PhotoEvidenceStrip";
import { ScanSources } from "../components/result/ScanSources";
import type { ObservationAreaSelection } from "../components/result/ObservationAreaReview";
import { ScanDebugOverlay } from "../components/result/ScanDebugOverlay";
import { IssueLine } from "../components/result/PositiveAnswerCard";
import { PartChipStrip } from "../components/result/lens/PartChipStrip";
import { MoreToolsSheet, type MoreToolsTab } from "../components/result/lens/MoreToolsSheet";
import { getLensObservations } from "../components/result/lens/formatObservation";
import { useProgressiveIsolation } from "../hooks/useProgressiveIsolation";
import { Badge, Button, Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/primitives";
import { getSimpleResultSummary } from "../lib/simpleResultSummary";
import { withLatestInspection } from "../lib/partInspection";
import { mergeCloudLookup } from "../lib/lookupMerge";
import { getAccountScope, isAccountScopeCurrent, isCurrentAccountRouteState } from "../lib/accountScope";
import { buildQuoteSanityCheckQuestion, deriveIssue, getAnswerBody, getSceneChips } from "../lib/resultFacts";
import { readLatestCapturedFrame, readLatestScanState, saveLatestScanState } from "../lib/utils";
import { buildScanReport } from "../services/report";
import { recordManualCorrection } from "../services/scanQualityMetrics";
import { getShopJob } from "../services/shop";
import {
  createLookup,
  getLookup,
  normalizeLookup,
  recordLookupAnalysisFailure,
  saveExistingLookup,
  scanStateFromLookup,
  updateLookup,
  updateLookupResult,
  updateLookupVisualSelection,
  withRetriedLookupResult,
} from "../services/storage";
import type {
  CapturedFrame,
  IdentificationResult,
  Lookup,
  Rating,
  ScanAnalysisState,
  ShopJob as ShopJobRecord,
  VisualFocusBox,
} from "../types";

type ResultRestoreStatus = "ready" | "loading" | "not-found" | "error";

export default function Result() {
  const { id } = useParams();
  return <ResultView key={id ?? "current-result"} id={id} />;
}

function ResultView({ id }: { id: string | undefined }) {
  const cloudSyncEnabled = isCloudSyncEnabled();
  const [mountedScope] = useState(getAccountScope);
  const location = useLocation();
  const routeState = isCurrentAccountRouteState(location.state) ? location.state : null;
  const navigate = useNavigate();
  const historyLookup = normalizeLookup(routeState?.savedLookup);
  const [lookup, setLookup] = useState<Lookup | null>(() => resolveRoutedLookup(id, routeState));
  const latestLookupRef = useRef(lookup);
  useEffect(() => {
    latestLookupRef.current = lookup;
  }, [lookup]);

  // Captured by the area editor's callback: a deleted device scan must not be recreated.
  const displayedDeviceLookupId = useMemo(() => (lookup && getLookup(lookup.id) ? lookup.id : null), [lookup]);
  const [restoreStatus, setRestoreStatus] = useState<ResultRestoreStatus>(() =>
    id && !resolveRoutedLookup(id, routeState) ? "loading" : "ready",
  );
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [liveScanState, setLiveScanState] = useState<ScanAnalysisState | null>(null);
  const [focusedObjectIndex, setFocusedObjectIndex] = useState<number | null>(null);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string>();
  const [evidenceViewRequest, setEvidenceViewRequest] = useState(0);
  const [requestedMeasurementIntent, setRequestedMeasurementIntent] = useState<{ id: number; lookup: Lookup }>();
  const [observationAreaSelection, setObservationAreaSelection] = useState<ObservationAreaSelection>();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsTab, setToolsTab] = useState<MoreToolsTab>("feedback");
  const photoCanvasRef = useRef<HTMLDivElement>(null);
  const [selectionStatus, setSelectionStatus] = useState<string | null>(null);
  const [selectionRetry, setSelectionRetry] = useState<Lookup | null>(null);
  const selectionSyncGenerationRef = useRef(0);

  const inspectionBase =
    historyLookup && historyLookup.id === id
      ? lookup
        ? mergeCloudLookup(lookup, historyLookup)
        : historyLookup
      : lookup;
  const inspectionLookup = inspectionBase ? withRetriedLookupResult(inspectionBase, liveScanState) : null;
  const [hasPendingRetryResult, setHasPendingRetryResult] = useState(false);
  const [retryInProgress, setRetryInProgress] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [retrySaveLabel, setRetrySaveLabel] = useState("Retry saving feedback");

  const scanState =
    liveScanState ??
    (lookup ? scanStateFromLookup(inspectionBase ?? lookup) : id ? null : getScanState(routeState));
  const currentScanStateRef = useRef(scanState);
  useEffect(() => {
    currentScanStateRef.current = scanState;
  }, [scanState]);

  const frame = scanState?.frame ?? (id ? undefined : readLatestCapturedFrame());
  const activePhotoId = selectedPhotoId ?? scanState?.selectedPart?.cropPhotoId;
  const selectedPhoto = scanState?.photos?.find((photo) => photo.id === activePhotoId);
  const displayFrame = selectedPhoto ?? frame;
  const isOverviewPhoto = !selectedPhoto || selectedPhoto.id === scanState?.photos?.[0]?.id;
  const hasMultiplePhotos = (scanState?.photos?.length ?? 0) > 1;

  const storedObjects = scanState?.isolatedObjects;
  const scanResult = scanState?.result;
  const scanFocusBox = scanState?.focusBox;
  const baseSceneObjects = useMemo(
    () =>
      storedObjects?.length
        ? storedObjects
        : scanResult
          ? createSceneCropFallbacks(sceneSelectionInputs(scanResult, scanFocusBox))
          : [],
    [storedObjects, scanResult, scanFocusBox],
  );

  // Quietly upgrade crop-only parts into real transparent cutouts in the background when supported.
  const progressive = useProgressiveIsolation({
    frameBase64: isOverviewPhoto ? displayFrame?.imageBase64 : undefined,
    objects: baseSceneObjects,
    enabled: Boolean(isOverviewPhoto && baseSceneObjects.length > 0 && restoreStatus === "ready"),
  });

  const sceneObjects = progressive.objects;
  const orderedObjects = useMemo(() => orderSceneObjects(sceneObjects), [sceneObjects]);
  const focusedObject =
    isOverviewPhoto && focusedObjectIndex !== null ? orderedObjects[focusedObjectIndex] : undefined;

  const capturedAt = frame?.capturedAt ? new Date(frame.capturedAt).toLocaleString() : null;
  const storageWarning = scanState?.storageWarning;
  const shopJob = scanState?.jobId ? getShopJob(scanState.jobId) : null;
  const canSaveForChat = Boolean(scanState?.frame && scanState.result);
  const datasetSourceUrls = scanState?.result ? getDatasetSourceUrls(scanState.result.evidence) : [];
  const simpleSummary = scanState?.result ? getSimpleResultSummary(scanState.result) : null;
  const manualCorrectionTrackedRef = useRef(false);
  const pendingRatingRef = useRef<Rating | undefined>(undefined);
  const pendingCorrectionRef = useRef<string | null | undefined>(undefined);
  const pendingRetryLookupRef = useRef<Lookup | null>(null);
  const locallySavedLookup = lookup ? getLookup(lookup.id) : null;
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    let cancelled = false;
    async function restoreResult() {
      await Promise.resolve();
      if (cancelled) return;
      if (!id) {
        setRestoreStatus("ready");
        setRestoreError(null);
        return;
      }

      const immediate = resolveRoutedLookup(
        id,
        isCurrentAccountRouteState(location.state) ? location.state : null,
      );
      if (immediate) {
        setLookup(immediate);
        setRestoreStatus("ready");
        setRestoreError(null);
        return;
      }

      setLookup(null);
      setLiveScanState(null);
      if (!cloudSyncEnabled) {
        setRestoreStatus("error");
        setRestoreError(
          "Cloud history is off. This scan is not saved on this device. Open saved scans to choose an available device record.",
        );
        return;
      }
      setRestoreStatus("loading");
      setRestoreError(null);

      let result: Awaited<ReturnType<typeof readCloudLookup>>;
      try {
        result = await readCloudLookup(id);
      } catch {
        if (!cancelled) {
          setRestoreStatus("error");
          setRestoreError("DeepSpec could not reach saved scans. Check your connection and try again.");
        }
        return;
      }
      if (cancelled) return;
      if (!isAccountScopeCurrent(mountedScope)) {
        setLookup(null);
        setRestoreStatus("error");
        setRestoreError("Account changed. Reload this saved scan from the current account.");
        return;
      }
      if (!result.ok) {
        setRestoreStatus("error");
        setRestoreError(result.message);
        return;
      }
      if (!result.value) {
        setRestoreStatus("not-found");
        return;
      }

      const local = getLookup(id);
      setLookup(local ? mergeCloudLookup(local, result.value) : result.value);
      setRestoreStatus("ready");
    }

    void restoreResult();

    return () => {
      cancelled = true;
    };
  }, [id, location.state, mountedScope, restoreAttempt, cloudSyncEnabled]);

  function trackManualCorrectionOnce() {
    if (manualCorrectionTrackedRef.current) {
      return;
    }
    manualCorrectionTrackedRef.current = true;
    recordManualCorrection();
  }

  function handleRating(rating: Rating) {
    if (!isAccountScopeCurrent(mountedScope)) return;
    if (!lookup) return;

    if (rating === "down") {
      trackManualCorrectionOnce();
    }

    if (pendingRetryLookupRef.current) {
      const correction = rating === "down" ? lookup.correction : null;
      pendingRatingRef.current = rating;
      pendingCorrectionRef.current = correction;
      pendingRetryLookupRef.current = { ...pendingRetryLookupRef.current, rating, correction };
      setLookup({ ...lookup, rating, correction });
      return;
    }

    const result = updateLookup(lookup.id, {
      rating,
      correction: rating === "down" ? lookup.correction : null,
    });
    pendingRatingRef.current = result.ok ? undefined : rating;
    handleLookupUpdate(result);
  }

  function handleCorrection(correction: string) {
    if (!isAccountScopeCurrent(mountedScope)) return;
    if (!lookup) return;

    if (correction.trim()) {
      trackManualCorrectionOnce();
    }

    if (pendingRetryLookupRef.current) {
      pendingCorrectionRef.current = correction;
      pendingRetryLookupRef.current = { ...pendingRetryLookupRef.current, correction };
      setLookup({ ...lookup, correction });
      return;
    }

    handleLookupUpdate(
      updateLookup(lookup.id, {
        ...(pendingRatingRef.current !== undefined ? { rating: pendingRatingRef.current } : {}),
        correction,
      }),
    );
  }

  function retryFeedbackSave() {
    if (!lookup || !isAccountScopeCurrent(mountedScope)) return;
    const pendingRetry = pendingRetryLookupRef.current;
    if (pendingRetry?.result) {
      const resultWrite = updateLookupResult(
        pendingRetry.id,
        pendingRetry.result,
        pendingRetry.provenance,
        pendingRetry.frame,
        pendingRetry,
      );
      if (!resultWrite.ok) {
        const retryLookup = {
          ...(resultWrite.value ?? pendingRetry),
          ...(pendingRatingRef.current !== undefined ? { rating: pendingRatingRef.current } : {}),
          ...(pendingCorrectionRef.current !== undefined ? { correction: pendingCorrectionRef.current } : {}),
        };
        pendingRetryLookupRef.current = retryLookup;
        handleLookupUpdate({ ...resultWrite, value: retryLookup }, "result");
        return;
      }

      pendingRetryLookupRef.current = null;
      setHasPendingRetryResult(false);
      if (pendingRatingRef.current !== undefined || pendingCorrectionRef.current !== undefined) {
        handleLookupUpdate(
          updateLookup(pendingRetry.id, {
            ...(pendingRatingRef.current !== undefined ? { rating: pendingRatingRef.current } : {}),
            ...(pendingCorrectionRef.current !== undefined ? { correction: pendingCorrectionRef.current } : {}),
          }),
        );
      } else {
        handleLookupUpdate(resultWrite);
      }
      return;
    }
    handleLookupUpdate(
      updateLookup(lookup.id, {
        ...(pendingRatingRef.current !== undefined ? { rating: pendingRatingRef.current } : {}),
        correction: lookup.correction,
      }),
    );
  }

  function saveCurrentScan() {
    if (!isAccountScopeCurrent(mountedScope)) return null;
    if (!scanState?.frame || !scanState.result) return null;

    const saved = inspectionLookup
      ? saveExistingLookup(inspectionLookup, liveScanState)
      : createLookup({
          frame: scanState.frame,
          photos: scanState.photos,
          photoRelationship: scanState.photoRelationship,
          selectedPart: scanState.selectedPart,
          isolatedObjects: scanState.isolatedObjects,
          focusBox: scanState.focusBox,
          focusMode: scanState.focusMode,
          isolatedImageBase64: scanState.isolatedImageBase64,
          result: scanState.result,
          analyzedAt: scanState.analyzedAt ?? new Date().toISOString(),
          scanQuality: scanState.scanQuality,
          provenance: scanState.provenance,
          customerVisibleReport: scanState.customerVisibleReport,
          jobId: scanState.jobId,
          orgId: scanState.orgId,
          reviewStatus: scanState.reviewStatus,
          technicianUserId: scanState.technicianUserId,
          vehicleContext: scanState.vehicleContext,
        });

    if (!saved.ok) {
      setSaveError(saved.message);
      return null;
    }

    setLookup(saved.value);
    setSaveError(null);
    return saved.value;
  }

  function handleSaveOnly() {
    saveCurrentScan();
  }

  function handleSaveAndAsk(question?: string) {
    if (!isAccountScopeCurrent(mountedScope) || pendingRetryLookupRef.current) return;
    const saved = lookup && locallySavedLookup ? lookup : saveCurrentScan();
    if (!saved) return;

    const query = question ? `?q=${encodeURIComponent(question)}` : "";
    navigate(`/result/${saved.id}/chat${query}`);
  }

  function handleLookupUpdate(
    result: ReturnType<typeof updateLookup>,
    failureKind: "feedback" | "result" = "feedback",
  ) {
    if (result.ok) {
      pendingRatingRef.current = undefined;
      pendingCorrectionRef.current = undefined;
      setLookup(result.value);
      setSaveError(null);
      setRetrySaveLabel("Retry saving feedback");
      return;
    }

    setSaveError(result.message);
    setRetrySaveLabel(failureKind === "result" ? "Retry saving scan result" : "Retry saving feedback");
    if (result.value) {
      pendingCorrectionRef.current = result.value.correction;
      setLookup(result.value);
    }
  }

  async function syncSelection(saved: Lookup) {
    const generation = ++selectionSyncGenerationRef.current;
    if (!getCloudSyncStatus().configured) {
      setSelectionStatus("Selection saved on this device. Cloud sync is off.");
      setSelectionRetry(null);
      return;
    }
    setSelectionStatus("Selection saved on this device. Saving to cloud…");
    setSelectionRetry(null);
    const result = await syncLookupToCloud(saved).catch(() => ({
      ok: false,
      message: "Cloud save was interrupted.",
    }));
    if (!isAccountScopeCurrent(mountedScope) || generation !== selectionSyncGenerationRef.current) return;
    setSelectionStatus(
      result.ok ? "Selection saved to cloud." : `Selection saved on this device. ${result.message}`,
    );
    setSelectionRetry(result.ok ? null : saved);
  }

  function handleCorrectFocus(box: VisualFocusBox, objectIndex: number | null) {
    if (!scanState || !isAccountScopeCurrent(mountedScope)) return;
    try {
      const latest = latestLookupRef.current;
      if (
        (lookup && latest?.id !== lookup.id) ||
        !currentScanStateRef.current ||
        !visualSelectionSourceMatches(currentScanStateRef.current, scanState, {
          lookupId: lookup?.id ?? latest?.id ?? "",
        })
      ) {
        setSelectionStatus(
          "The displayed scan changed while you were editing. Reopen the scan before correcting the area.",
        );
        return;
      }
      const target = lookup ?? latest;
      const local = target ? getLookup(target.id) : null;
      if ((displayedDeviceLookupId || (!lookup && latest)) && !local) {
        setSelectionStatus(
          "This device scan was removed while you were editing. The area was not saved. Reopen Saved scans.",
        );
        return;
      }
      const current = local ?? target;
      const corrected = correctScanSelection(scanState, box, objectIndex);
      const saved = local
        ? updateLookupVisualSelection(local.id, box, objectIndex, scanState)
        : current
          ? saveExistingLookup({ ...current, ...corrected })
          : createLookup(corrected);
      if (!saved.ok) {
        setSelectionStatus(`Selection was not saved. ${saved.message}`);
        return;
      }
      if (!saved.value) {
        setSelectionStatus("Selection was not saved. This saved scan was not found.");
        return;
      }
      setLookup(saved.value);
      setLiveScanState(null);
      saveLatestScanState(scanStateFromLookup(saved.value));
      void syncSelection(saved.value);
    } catch (error) {
      setSelectionStatus(error instanceof Error ? error.message : "Selection was not saved. Try again.");
    }
  }

  function handleSelectEvidencePhoto(photoId: string) {
    setFocusedObjectIndex(null);
    setSelectedPhotoId(photoId);
    setEvidenceViewRequest((request) => request + 1);
    photoCanvasRef.current?.focus({ preventScroll: true });
    photoCanvasRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function openMoreTools(tab: MoreToolsTab = "feedback") {
    setToolsTab(tab);
    setToolsOpen(true);
  }

  return (
    <main className="ds-result-page ds-workbench min-h-dvh bg-[#080B10] text-[#EEF5FB]">
      <h1 className="sr-only">{simpleSummary?.title ?? "Captured frame"}</h1>

      <div className="mx-auto grid min-h-dvh w-full max-w-[1600px] lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-4 lg:p-4">
        {/* Full-bleed Google Lens interactive photo hero */}
        <section
          aria-label="Scan photo"
          data-testid="result-photo-panel"
          className="relative flex flex-col overflow-hidden bg-[#05080D] text-white lg:sticky lg:top-4 lg:h-[calc(100dvh-32px)] lg:rounded-[24px] lg:border lg:border-white/10"
        >
          {/* Minimal floating translucent top bar */}
          <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 bg-gradient-to-b from-[#05080D]/80 via-[#05080D]/35 to-transparent px-3 pb-6 pt-[max(12px,env(safe-area-inset-top))]">
            <Link
              to="/scan"
              aria-label="Back to scanner"
              className="pointer-events-auto inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/14 bg-[#080B10]/72 px-3.5 text-xs font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md transition-colors hover:border-white/28 hover:bg-[#0D1520]"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              Back
            </Link>

            <nav className="pointer-events-auto flex items-center gap-2" aria-label="Scan navigation">
              <Link
                to="/history"
                aria-label="Open saved scan history"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/14 bg-[#080B10]/72 px-3.5 text-xs font-semibold text-[#D4E4F0] shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md transition-colors hover:border-white/28 hover:text-white"
              >
                <History className="size-3.5 text-[#86B2C0]" aria-hidden />
                Saved
              </Link>
              <button
                type="button"
                aria-label="More tools"
                onClick={() => openMoreTools("feedback")}
                className="inline-flex size-10 items-center justify-center rounded-full border border-white/14 bg-[#080B10]/72 text-[#D4E4F0] shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md transition-colors hover:border-white/28 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0]"
              >
                <MoreHorizontal className="size-4" aria-hidden />
              </button>
            </nav>
          </header>

          {/* Main photo stage */}
          <div
            ref={photoCanvasRef}
            tabIndex={-1}
            aria-label="Selected inspection photo"
            data-testid="result-photo-canvas"
            className="relative h-[58dvh] min-h-[360px] flex-none lg:h-auto lg:flex-1"
          >
            {displayFrame?.imageBase64 ? (
              <IsolatedPartView
                key={evidenceViewRequest}
                initialView={evidenceViewRequest ? "original" : undefined}
                frameBase64={displayFrame.imageBase64}
                isolatedImageBase64={isOverviewPhoto ? scanState?.isolatedImageBase64 : undefined}
                focusBox={isOverviewPhoto ? scanState?.focusBox : undefined}
                focusMode={isOverviewPhoto ? (scanState?.focusMode ?? "full_frame") : "full_frame"}
                label={simpleSummary?.title ?? "Captured frame"}
                issue={isOverviewPhoto && scanState?.result ? deriveIssue(scanState.result) : null}
                sceneChips={isOverviewPhoto && scanState?.result ? getSceneChips(scanState.result) : undefined}
                objects={isOverviewPhoto ? sceneObjects : undefined}
                isIsolating={progressive.status === "isolating"}
                onCorrectFocus={
                  isOverviewPhoto && !hasPendingRetryResult && (storedObjects?.length || !sceneObjects.length)
                    ? handleCorrectFocus
                    : undefined
                }
                focusedObjectIndex={focusedObjectIndex}
                onFocusObject={setFocusedObjectIndex}
                variant="result"
              />
            ) : (
              <div className="absolute inset-0 grid place-items-center bg-[#060C14] px-8 text-center text-sm text-[#8BA9C4]">
                {getRestorePhotoMessage(restoreStatus)}
              </div>
            )}
          </div>

          {/* Multi-photo strip ONLY when the scan has 2+ photos */}
          {hasMultiplePhotos ? (
            <PhotoEvidenceStrip
              photos={scanState?.photos}
              photoRelationship={scanState?.photoRelationship}
              pipelineVersion={scanState?.result ? scanState.result.modelRun?.pipelineVersion : null}
              selectedId={activePhotoId}
              onSelect={(photoId) => {
                setFocusedObjectIndex(null);
                setSelectedPhotoId(photoId);
                setEvidenceViewRequest(0);
              }}
            />
          ) : null}
        </section>

        {/* Clean Google Lens Answer Sheet / Desktop Side Panel */}
        <div
          data-testid="result-overview-panel"
          className="ds-result-sheet relative min-w-0 rounded-t-[28px] border-t border-white/10 bg-[#080B10] px-4 pb-8 pt-3 lg:max-h-[calc(100dvh-32px)] lg:overflow-y-auto lg:rounded-[24px] lg:border lg:border-white/10 lg:px-4 lg:py-4"
        >
          <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/18 lg:hidden" />

          <div className="space-y-3">
            {/* Horizontal scrollable part chip strip — directly below photo on mobile, top of right panel on desktop */}
            {restoreStatus === "ready" && isOverviewPhoto && orderedObjects.length > 0 ? (
              <PartChipStrip
                objects={orderedObjects}
                focusedIndex={focusedObjectIndex}
                frameBase64={displayFrame?.imageBase64}
                disabled={retryInProgress || hasPendingRetryResult}
                onSelect={setFocusedObjectIndex}
                className="-mx-4 lg:mx-0"
              />
            ) : null}

            {restoreStatus !== "ready" ? (
              <ResultRestoreState
                message={restoreError}
                onRetry={cloudSyncEnabled ? () => setRestoreAttempt((attempt) => attempt + 1) : undefined}
                status={restoreStatus}
              />
            ) : (
              <>
                {storageWarning ? <StorageWarning message={storageWarning} /> : null}
                {saveError ? (
                  <StorageWarning
                    message={saveError}
                    actionLabel={lookup ? retrySaveLabel : undefined}
                    onAction={lookup ? retryFeedbackSave : undefined}
                  />
                ) : null}
                {selectionStatus ? (
                  <p
                    role="status"
                    className="rounded-2xl border border-white/12 bg-[#0D1520] px-3.5 py-2.5 text-xs leading-5 text-[#D4E4F0]"
                  >
                    {selectionStatus}
                    {selectionRetry ? (
                      <button
                        type="button"
                        className="ml-2 font-semibold text-[#86B2C0] underline underline-offset-2"
                        onClick={() => void syncSelection(selectionRetry)}
                      >
                        Retry cloud selection save
                      </button>
                    ) : null}
                  </p>
                ) : null}
                {shopJob ? <ShopJobBanner job={shopJob} /> : null}

                {focusedObject && scanState ? (
                  <motion.div
                    key={`part-${focusedObjectIndex}-${focusedObject.name}`}
                    initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16 }}
                  >
                    <ResultScenePartCard
                      key={JSON.stringify([
                        frame?.capturedAt,
                        focusedObject.name,
                        focusedObject.focusBox,
                        focusedObject.correctedAt,
                      ])}
                      object={focusedObject}
                      scan={scanState}
                      parentId={lookup?.id}
                      partIndex={focusedObjectIndex ?? undefined}
                      totalParts={orderedObjects.length}
                      disabled={retryInProgress || hasPendingRetryResult}
                      isIsolating={progressive.status === "isolating"}
                      onRetryCutout={progressive.status !== "ready" ? progressive.retry : undefined}
                      onBack={() => setFocusedObjectIndex(null)}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="overview-card"
                    initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-3"
                  >
                    {scanState?.result ? (
                      <LensAnswerCard
                        result={scanState.result}
                        capturedAt={capturedAt}
                        canSaveForChat={canSaveForChat}
                        askDisabled={hasPendingRetryResult}
                        lookupId={locallySavedLookup?.id ?? null}
                        shareLookup={inspectionLookup}
                        onSaveAndAsk={handleSaveAndAsk}
                        onSaveOnly={handleSaveOnly}
                      />
                    ) : null}

                    {scanState?.errorMessage ? (
                      <AnalysisError
                        code={scanState.errorCode}
                        captureMode={
                          scanState.provenance?.captureMode ?? lookup?.provenance.captureMode ?? "camera"
                        }
                        message={scanState.errorMessage}
                        capturedAt={capturedAt}
                        frame={frame}
                        photos={scanState.photos}
                        photoRelationship={scanState.photoRelationship}
                        lookup={locallySavedLookup ? lookup : null}
                        vehicleContext={lookup?.vehicleContext ?? scanState.vehicleContext}
                        onRetryBusyChange={setRetryInProgress}
                        onLookupRetrySuccess={(updatedLookup, warning) => {
                          pendingRetryLookupRef.current = warning ? updatedLookup : null;
                          setHasPendingRetryResult(Boolean(warning));
                          setLookup(updatedLookup);
                          setSaveError(warning ?? null);
                          setRetrySaveLabel(
                            warning ? "Retry saving scan result" : "Retry saving feedback",
                          );
                        }}
                        onScanRetrySuccess={(nextScanState, sourceFrame) => {
                          const current = currentScanStateRef.current;
                          if (
                            !current ||
                            current.frame.imageBase64 !== sourceFrame.imageBase64 ||
                            current.frame.capturedAt !== sourceFrame.capturedAt ||
                            nextScanState.frame.capturedAt !== sourceFrame.capturedAt
                          ) {
                            setSaveError(
                              "The original photo changed during retry. Reopen the scan before retrying.",
                            );
                            return;
                          }
                          const restored = {
                            ...current,
                            ...nextScanState,
                            errorCode: undefined,
                            errorMessage: undefined,
                          };
                          setLiveScanState(restored);
                          saveLatestScanState(restored);
                        }}
                      />
                    ) : null}

                    {!scanState?.result && !scanState?.errorMessage ? (
                      <NotAnalyzed capturedAt={capturedAt} />
                    ) : null}
                  </motion.div>
                )}

                {/* Single clean row opening all shop / mechanic / feedback / compliance tools */}
                <button
                  type="button"
                  onClick={() => openMoreTools("feedback")}
                  className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0D1520] px-4 py-3 text-left transition-colors hover:border-white/20 hover:bg-[#111D2C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0]"
                >
                  <span className="flex items-center gap-2.5">
                    <SlidersHorizontal className="size-4 text-[#86B2C0]" aria-hidden />
                    <span className="text-sm font-semibold text-[#EEF5FB]">Shop &amp; inspection tools</span>
                  </span>
                  <ChevronRight className="size-4 text-[#6E90AE]" aria-hidden />
                </button>
              </>
            )}
          </div>

          <Button
            variant="ghost"
            size="md"
            className="mt-4 w-full text-[#8BA9C4] hover:text-white"
            onClick={() => navigate("/scan")}
          >
            Try another scan
          </Button>
        </div>
      </div>

      {/* All secondary mechanic, feedback, fitment, recall, export & privacy tools tucked cleanly in one sheet */}
      <MoreToolsSheet
        open={toolsOpen}
        onOpenChange={setToolsOpen}
        activeTab={toolsTab}
        onTabChange={setToolsTab}
        scanState={scanState}
        lookup={lookup}
        inspectionLookup={inspectionLookup}
        locallySavedLookup={locallySavedLookup}
        datasetSourceUrls={datasetSourceUrls}
        saveError={saveError}
        retrySaveLabel={retrySaveLabel}
        retryInProgress={retryInProgress}
        hasPendingRetryResult={hasPendingRetryResult}
        hasSelectionRetry={Boolean(selectionRetry)}
        observationAreaSelection={observationAreaSelection}
        onReviewObservation={setObservationAreaSelection}
        requestedMeasurementIntent={requestedMeasurementIntent}
        onRecordMeasurement={() => {
          if (!inspectionLookup) return;
          setRequestedMeasurementIntent((previous) => ({
            id: (previous?.id ?? 0) + 1,
            lookup: inspectionLookup,
          }));
        }}
        onSelectPhoto={handleSelectEvidencePhoto}
        onRating={handleRating}
        onCorrectionChange={handleCorrection}
        onRetrySave={retryFeedbackSave}
        onInspectionSaved={(saved) =>
          setLookup({
            ...saved,
            ...(pendingRatingRef.current !== undefined ? { rating: pendingRatingRef.current } : {}),
            ...(pendingCorrectionRef.current !== undefined ? { correction: pendingCorrectionRef.current } : {}),
          })
        }
      />

      <ScanDebugOverlay info={scanState?.debug} />
    </main>
  );
}

function LensAnswerCard({
  askDisabled,
  canSaveForChat,
  capturedAt,
  lookupId,
  shareLookup,
  onSaveAndAsk,
  onSaveOnly,
  result,
}: {
  askDisabled: boolean;
  canSaveForChat: boolean;
  capturedAt: string | null;
  lookupId: string | null;
  shareLookup: Lookup | null;
  onSaveAndAsk: (question?: string) => void;
  onSaveOnly: () => void;
  result: IdentificationResult;
}) {
  const summary = getSimpleResultSummary(result);
  const modelRouteNotice = getModelRouteNotice(result);
  const observations = useMemo(() => getLensObservations(result, 3), [result]);
  const showSafetyWarning = result.isSafetyCritical || result.safetyTriage === "needs_professional";
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  const confidenceVariant =
    result.confidence === "high" ? "success" : result.confidence === "medium" ? "cyan" : "warning";

  async function handleQuickShare() {
    if (!shareLookup) return;
    const report = buildScanReport(shareLookup);
    try {
      if (navigator.share) {
        await navigator.share({ title: `Deep Spec: ${shareLookup.trainingLabel}`, text: report });
        setShareStatus("Shared");
        return;
      }
      await navigator.clipboard.writeText(report);
      setShareStatus("Copied to clipboard");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareStatus("Unable to share from this browser");
    }
  }

  return (
    <section className="space-y-4 rounded-[24px] border border-white/10 bg-[#0D1520] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.35)]">
      {/* Header: Part Name + clean confidence badge */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={confidenceVariant} className="capitalize">
            {result.confidence} confidence
          </Badge>
          {result.scanCategory && result.scanCategory !== "unknown" ? (
            <Badge variant="muted" className="capitalize">
              {result.scanCategory.replaceAll("_", " ")}
            </Badge>
          ) : null}
          {lookupId ? (
            <Badge variant="default" className="ml-auto">
              <Check className="size-3 text-[#6FA98B]" aria-hidden />
              Saved
            </Badge>
          ) : null}
        </div>

        <h2 className="text-2xl font-extrabold tracking-tight text-white">{summary.title}</h2>

        {isOnDeviceResult(result) ? (
          <p className="rounded-xl border border-[#C99A5B]/35 bg-[#C99A5B]/12 px-3 py-2 text-xs font-medium leading-5 text-[#EED5B0]">
            Offline estimate from the on-device model. Reconnect for a full Deep Spec analysis.
          </p>
        ) : modelRouteNotice ? (
          <p className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs leading-5 text-[#B2CCDF]">
            {modelRouteNotice}
          </p>
        ) : null}
      </div>

      {/* Prominent safety banner ONLY when safety-critical */}
      {showSafetyWarning ? (
        <section
          aria-label="Safety action"
          className="rounded-2xl border border-[#C99A5B]/45 bg-[#C99A5B]/14 p-3.5"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#E6C28F]" aria-hidden />
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-bold text-[#F3D5A8]">Professional check needed</p>
              <p className="text-xs font-medium leading-5 text-[#F6E8D0]">
                {result.nextAction.trim() || "Check this safety item before driving or repairing."}
              </p>
              <p className="text-xs leading-5 text-[#D8C5A5]">
                Verify before driving or repairing. The scan reads visible clues; this category affects safety.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* Concise plain-English answer & visible issue */}
      <div className="space-y-1.5">
        <IssueLine result={result} variant="result" />
        <p className="text-sm leading-6 text-[#C7D8E6]">{getAnswerBody(result, summary)}</p>
      </div>

      {/* 3 clear primary Lens actions */}
      <div className="space-y-2">
        {askDisabled ? (
          <p id="ask-save-required" className="text-xs font-medium text-[#E6C28F]">
            Retry saving the scan result to enable Ask.
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          {/* Action 1: Ask about this (full-width bright primary CTA) */}
          {askDisabled ? (
            <Button
              variant="secondary"
              size="lg"
              disabled
              aria-describedby="ask-save-required"
              className="col-span-2 w-full"
            >
              <MessageSquare className="size-4" aria-hidden />
              Ask about this
            </Button>
          ) : lookupId ? (
            <Link
              to={`/result/${lookupId}/chat`}
              className="col-span-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-white/80 bg-[linear-gradient(180deg,#FCFEFF_0%,#E8F1F7_58%,#DCE7F0_100%)] px-5 text-sm font-bold text-[#08131E] shadow-[inset_0_1px_0_#fff,0_0_24px_rgba(124,204,235,0.28),0_8px_22px_rgba(0,0,0,0.35)] transition-all hover:brightness-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A8DCF0]"
            >
              <MessageSquare className="size-4" aria-hidden />
              Ask about this
            </Link>
          ) : canSaveForChat ? (
            <Button
              variant="primary"
              size="lg"
              onClick={() => onSaveAndAsk()}
              className="col-span-2 w-full"
            >
              <MessageSquare className="size-4" aria-hidden />
              Ask about this
            </Button>
          ) : null}

          {/* Action 2: Add angle */}
          <Link
            to="/scan"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-white/12 bg-[#111B27] px-4 text-xs font-semibold text-[#EEF5FB] transition-colors hover:border-white/25 hover:bg-[#172536] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0]"
          >
            <Camera className="size-3.5 text-[#86B2C0]" aria-hidden />
            Add angle
          </Link>

          {/* Action 3: Save (when unsaved) or Share (when saved) */}
          {lookupId && shareLookup ? (
            <Button variant="secondary" size="md" onClick={() => void handleQuickShare()} className="text-xs">
              <Share2 className="size-3.5 text-[#86B2C0]" aria-hidden />
              Share
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="md"
              disabled={Boolean(lookupId) || !canSaveForChat}
              onClick={onSaveOnly}
              className="text-xs"
            >
              <Bookmark className="size-3.5 text-[#86B2C0]" aria-hidden />
              {lookupId ? "Saved" : "Save"}
            </Button>
          )}
        </div>

        {shareStatus ? (
          <p role="status" className="text-xs font-medium text-[#AAC9D3]">
            {shareStatus}
          </p>
        ) : null}
      </div>

      {/* Clean Radix 3-tab strip: Overview | Text | Sources */}
      <Tabs defaultValue="overview" className="pt-1">
        <TabsList aria-label="Result sections">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="text">Text</TabsTrigger>
          <TabsTrigger value="sources">Sources</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          {observations.length > 0 ? (
            <div data-testid="lens-observations" className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#6E90AE]">
                What&apos;s visible
              </p>
              <ul className="space-y-2 text-xs leading-5 text-[#D4E4F0]">
                {observations.map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[#86B2C0]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <CandidateMatches result={result} />

          <FollowUpPrompts
            lookupId={lookupId}
            disabled={askDisabled}
            onSaveAndAsk={onSaveAndAsk}
            result={result}
          />

          {capturedAt ? (
            <p className="text-[11px] text-[#6E90AE]">Captured {capturedAt}</p>
          ) : null}
        </TabsContent>

        <TabsContent value="text">
          <DetectedText result={result} />
        </TabsContent>

        <TabsContent value="sources">
          <ScanSources sources={result.sourceLinks} researchTerm={`${result.partName} car part`} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

function CandidateMatches({ result }: { result: IdentificationResult }) {
  if (!result.candidateMatches.length) return null;
  return (
    <section className="space-y-2 border-t border-white/10 pt-3" aria-label="Other possible matches">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#6E90AE]">
        Could also be
      </h3>
      <div className="space-y-2">
        {result.candidateMatches.slice(0, 3).map((candidate) => (
          <article
            key={`${candidate.partName}:${candidate.reason}`}
            className="rounded-xl border border-white/8 bg-[#080E16] p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-white">{candidate.partName}</p>
              <Badge variant="muted" className="capitalize">
                {candidate.confidence}
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-[#8BA9C4]">{candidate.reason}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function DetectedText({ result }: { result: IdentificationResult }) {
  const [copyStatus, setCopyStatus] = useState("");
  const findings = [
    ...new Set(
      result.evidence
        .map((item) => item.match(/^OCR label text:\s*(.+)$/i)?.[1]?.replace(/\s+/g, " ").trim())
        .filter((text): text is string => Boolean(text)),
    ),
  ].slice(0, 3);

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Copy failed");
    }
  }

  return (
    <section aria-label="Text output" className="space-y-3">
      {findings.length ? (
        findings.map((text) => {
          const codes = [
            ...new Set(
              (text.match(/\b[A-Z0-9][A-Z0-9./#:-]{3,}[A-Z0-9]\b/gi) ?? [])
                .filter((token) => /\d/.test(token) && /[A-Z./#:-]/i.test(token))
                .map((token) => token.toUpperCase()),
            ),
          ].slice(0, 4);

          return (
            <article key={text} className="rounded-2xl border border-white/10 bg-[#080E16] p-3.5">
              <p className="break-words font-mono text-sm font-bold leading-6 text-white">{text}</p>
              {codes.length ? (
                <p className="mt-1.5 break-words text-xs text-[#8BA9C4]">
                  Codes: <span className="font-mono text-[#D4E4F0]">{codes.join(" · ")}</span>
                </p>
              ) : null}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(text)}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 text-xs font-semibold text-[#EEF5FB] hover:bg-white/[0.08]"
                >
                  <Copy className="size-3.5 text-[#86B2C0]" aria-hidden />
                  Copy text
                </button>
                <a
                  href={`https://www.google.com/search?q=${encodeURIComponent(text)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 text-xs font-semibold text-[#EEF5FB] hover:bg-white/[0.08]"
                >
                  <ExternalLink className="size-3.5 text-[#86B2C0]" aria-hidden />
                  Search exact
                </a>
                <a
                  href={`https://www.google.com/search?q=${encodeURIComponent(`${text} ${result.partName} car part`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="col-span-2 inline-flex min-h-9 items-center justify-center rounded-full bg-[#F5F8FC] px-3 text-xs font-bold text-[#08131E] hover:brightness-105"
                >
                  Search with part
                </a>
              </div>
            </article>
          );
        })
      ) : (
        <p className="rounded-2xl border border-white/8 bg-[#080E16] p-3.5 text-xs leading-5 text-[#8BA9C4]">
          No readable label text was detected. Add a closer angle of any stamped code or sticker.
        </p>
      )}
      {copyStatus ? (
        <p role="status" className="text-xs text-[#AAC9D3]">
          {copyStatus}
        </p>
      ) : null}
    </section>
  );
}

function FollowUpPrompts({
  lookupId,
  disabled,
  onSaveAndAsk,
  result,
}: {
  lookupId: string | null;
  disabled: boolean;
  onSaveAndAsk: (question?: string) => void;
  result: IdentificationResult;
}) {
  const prompts = [
    { label: "What should I check next?", question: "What should I check next?", highlight: false },
    { label: "How serious is this?", question: "How serious is this?", highlight: false },
    {
      label: result.needsBetterPhoto ? "What photo angle would help?" : "What symptoms match this part?",
      question: result.needsBetterPhoto ? "What photo angle would help?" : "What symptoms match this part?",
      highlight: false,
    },
    {
      label: "Quote & sanity check",
      question: buildQuoteSanityCheckQuestion(result.partName),
      highlight: true,
    },
  ];

  const promptClass = (highlight: boolean) =>
    highlight
      ? "inline-flex min-h-9 items-center rounded-full border border-[#8AC7DE]/45 bg-[#5E93A6]/14 px-3 py-1.5 text-left text-xs font-semibold text-[#E6F4FA] shadow-[0_0_16px_rgba(114,190,220,0.18)] transition-colors hover:border-[#A8DCF0] hover:bg-[#5E93A6]/22 disabled:opacity-45"
      : "inline-flex min-h-9 items-center rounded-full border border-white/10 bg-[#080E16] px-3 py-1.5 text-left text-xs font-medium text-[#D4E4F0] transition-colors hover:border-[#86B2C0]/50 hover:text-white disabled:opacity-45";

  return (
    <section className="space-y-2 border-t border-white/10 pt-3" aria-label="Follow-up questions">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#6E90AE]">Quick questions</h3>
      <div className="flex flex-wrap gap-1.5">
        {prompts.map(({ label, question, highlight }) =>
          lookupId && !disabled ? (
            <Link
              key={label}
              to={`/result/${lookupId}/chat?q=${encodeURIComponent(question)}`}
              className={promptClass(highlight)}
            >
              {label}
            </Link>
          ) : (
            <button
              key={label}
              type="button"
              disabled={disabled}
              onClick={() => onSaveAndAsk(question)}
              className={promptClass(highlight)}
            >
              {label}
            </button>
          ),
        )}
      </div>
    </section>
  );
}

function resolveRoutedLookup(id: string | undefined, routeState: unknown): Lookup | null {
  if (!id) return null;
  const local = getLookup(id);
  const fromRoute = normalizeLookup(
    routeState && typeof routeState === "object" && "savedLookup" in routeState ? routeState.savedLookup : null,
  );
  const exactRoute = fromRoute?.id === id ? fromRoute : null;
  if (local && exactRoute) return withLatestInspection(local, exactRoute);
  return local ?? exactRoute;
}

function getRestorePhotoMessage(status: ResultRestoreStatus) {
  if (status === "loading") return "Loading saved scan...";
  if (status === "not-found") return "Saved scan not found.";
  if (status === "error") return "Saved scan unavailable.";
  return "No frame captured.";
}

function ResultRestoreState({
  message,
  onRetry,
  status,
}: {
  message: string | null;
  onRetry?: () => void;
  status: Exclude<ResultRestoreStatus, "ready">;
}) {
  if (status === "loading") {
    return (
      <section aria-live="polite" className="rounded-[24px] border border-white/10 bg-[#0D1520] p-5">
        <p className="text-sm font-bold text-[#AAC9D3]">Loading saved scan...</p>
        <p className="mt-2 text-xs leading-5 text-[#8BA9C4]">
          Checking this signed-in account for the exact result.
        </p>
      </section>
    );
  }

  if (status === "not-found") {
    return (
      <section className="rounded-[24px] border border-white/10 bg-[#0D1520] p-5">
        <h2 className="text-lg font-extrabold tracking-tight text-white">Saved scan not found</h2>
        <p className="mt-2 text-xs leading-5 text-[#8BA9C4]">
          No scan with this link exists in your signed-in account.
        </p>
        <Link
          className="mt-4 inline-flex min-h-10 items-center rounded-full border border-white/14 bg-white/[0.05] px-4 text-xs font-semibold text-white hover:bg-white/[0.1]"
          to="/history"
        >
          Open saved scans
        </Link>
      </section>
    );
  }

  return (
    <section
      className="rounded-[24px] border border-[#C99A5B]/40 bg-[#C99A5B]/12 p-5"
      role="alert"
    >
      <h2 className="text-lg font-extrabold tracking-tight text-white">Saved scan unavailable</h2>
      <p className="mt-2 text-xs leading-5 text-[#EED5B0]">
        {message ?? "DeepSpec could not load this saved scan."}
      </p>
      {onRetry ? (
        <Button variant="primary" size="md" className="mt-4" onClick={onRetry}>
          Retry loading
        </Button>
      ) : (
        <Link
          className="mt-4 inline-flex min-h-10 items-center rounded-full border border-white/14 bg-white/[0.05] px-4 text-xs font-semibold text-white hover:bg-white/[0.1]"
          to="/history"
        >
          Open saved scans
        </Link>
      )}
    </section>
  );
}

function ShopJobBanner({ job }: { job: ShopJobRecord }) {
  return (
    <section className="rounded-2xl border border-[#5E93A6]/35 bg-[#0D1520] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#86B2C0]">Saved to shop job</p>
          <h2 className="mt-0.5 truncate text-base font-bold text-white">{job.title}</h2>
          <p className="text-xs text-[#8BA9C4]">
            {job.year} {job.make} {job.model} / {job.technicianName}
          </p>
        </div>
        <Link
          to={`/shop/jobs/${encodeURIComponent(job.id)}`}
          className="inline-flex min-h-9 items-center rounded-full border border-white/14 bg-white/[0.06] px-3.5 text-xs font-semibold text-white hover:bg-white/[0.12]"
        >
          Open job
        </Link>
      </div>
    </section>
  );
}

function StorageWarning({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <section className="rounded-2xl border border-[#C99A5B]/40 bg-[#C99A5B]/12 p-4">
      <p className="text-xs font-bold text-[#F3D5A8]">Not saved locally</p>
      <p className="mt-1 text-xs leading-5 text-[#EED5B0]">{message}</p>
      {actionLabel && onAction ? (
        <Button variant="secondary" size="sm" onClick={onAction} className="mt-3">
          <RefreshCw className="size-3.5" aria-hidden />
          {actionLabel}
        </Button>
      ) : null}
    </section>
  );
}

function getModelRouteNotice(result: IdentificationResult) {
  const provider = result.modelRun?.provider;
  if (provider === "huggingface" || provider === "groq") {
    return "Analysis completed using a DeepSpec cloud model. Double-check critical details before relying on it.";
  }
  if (provider === "ollama") {
    return "Analysis completed using a locally hosted model. Double-check critical details before relying on it.";
  }
  return null;
}

function isOnDeviceResult(result: IdentificationResult) {
  return result.modelRun?.provider === "on-device";
}

function AnalysisError({
  capturedAt,
  captureMode,
  code,
  frame,
  photos,
  photoRelationship,
  lookup,
  message,
  vehicleContext,
  onLookupRetrySuccess,
  onScanRetrySuccess,
  onRetryBusyChange,
}: {
  capturedAt: string | null;
  captureMode: "camera" | "upload";
  code?: string;
  frame: CapturedFrame | null | undefined;
  photos?: ScanAnalysisState["photos"];
  photoRelationship?: ScanAnalysisState["photoRelationship"];
  lookup: Lookup | null;
  vehicleContext?: Lookup["vehicleContext"];
  message: string;
  onLookupRetrySuccess: (updatedLookup: Lookup, warning?: string) => void;
  onScanRetrySuccess: (scanState: ScanAnalysisState, sourceFrame: CapturedFrame) => void;
  onRetryBusyChange: (busy: boolean) => void;
}) {
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== "undefined" ? navigator.onLine : true));
  const [isRetrying, setIsRetrying] = useState(false);
  const [mountedScope] = useState(getAccountScope);
  const isMountedRef = useRef(true);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryErrorCode, setRetryErrorCode] = useState<string | null>(null);
  const currentCode = retryErrorCode ?? code;
  const errorDetails = getAIErrorDetails(currentCode);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  async function handleRetry() {
    const scope = mountedScope;
    const retryFrame = lookup?.frame ?? frame;
    const isCurrentRetry = () => isMountedRef.current && isAccountScopeCurrent(scope);
    if (!retryFrame || isRetrying || !isCurrentRetry()) return;
    setIsRetrying(true);
    onRetryBusyChange(true);
    setRetryError(null);
    const attemptId = createAnalysisAttemptId();

    try {
      const identificationFrame = await prepareRetryFrame(retryFrame);
      if (!isCurrentRetry()) return;
      const result = applyShopFitmentContext(
        await identifyCapturedFrame(identificationFrame, undefined, undefined, {
          vehicleContext,
          photos: lookup?.photos ?? photos,
          photoRelationship: lookup ? lookup.photoRelationship : photoRelationship,
          selectedPart: lookup?.selectedPart,
        }),
        vehicleContext,
      );
      if (!isCurrentRetry()) return;
      if (lookup) {
        const updateResult = updateLookupResult(
          lookup.id,
          result,
          {
            analysisSource: "manual_retry",
            savedAt: new Date().toISOString(),
          },
          identificationFrame,
          lookup,
        );
        if (updateResult.value) {
          onLookupRetrySuccess(updateResult.value, updateResult.ok ? undefined : updateResult.message);
        } else {
          setRetryError(updateResult.ok ? "This saved scan was not found." : updateResult.message);
        }
      } else {
        onScanRetrySuccess(
          {
            frame: identificationFrame,
            photos,
            photoRelationship,
            result,
            analysisAttemptId: attemptId,
            vehicleContext,
            analyzedAt: new Date().toISOString(),
            provenance: {
              analysisSource: "manual_retry",
              captureMode,
              savedAt: new Date().toISOString(),
            },
          },
          retryFrame,
        );
      }
    } catch (err) {
      if (isCurrentRetry()) {
        const nextMessage = getAIErrorMessage(err);
        setRetryError(nextMessage);
        setRetryErrorCode(err instanceof AIServiceError ? err.code : null);
        if (lookup) {
          const saved = recordLookupAnalysisFailure(
            lookup.id,
            {
              attemptId,
              errorCode: err instanceof AIServiceError ? err.code : "analysis_failed",
              errorMessage: nextMessage,
              attemptedAt: new Date().toISOString(),
            },
            lookup,
          );
          if (!saved.ok) setRetryError(`${nextMessage} ${saved.message}`);
          else if (saved.value) void syncAnalysisFailuresToCloud(saved.value);
        }
      }
    } finally {
      onRetryBusyChange(false);
      if (isMountedRef.current) setIsRetrying(false);
    }
  }

  return (
    <section className="rounded-[24px] border border-[#C2766B]/35 bg-[#C2766B]/10 p-5">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#EAB6AE]">
        {errorDetails.category === "provider_unavailable"
          ? "Provider unavailable"
          : "Identification needs another pass"}
      </p>
      <h2 className="mt-1.5 text-lg font-extrabold tracking-tight text-white">{errorDetails.title}</h2>
      <p className="mt-2 text-xs leading-5 text-[#E8D6D3]">{retryError ?? message}</p>
      <p className="mt-2 text-xs leading-5 text-[#B2CCDF]">{errorDetails.description}</p>
      {capturedAt ? <p className="mt-2 text-[11px] text-[#8BA9C4]">Captured {capturedAt}</p> : null}

      {frame && currentCode !== "response_blocked" ? (
        <div className="mt-4 border-t border-white/10 pt-3.5">
          <p className="text-xs text-[#8BA9C4]">
            {isOnline ? "Connection is active." : "Offline. Reconnect to retry."}
          </p>
          <Button
            variant="primary"
            size="lg"
            className="mt-3 w-full"
            disabled={!isOnline || isRetrying}
            onClick={() => void handleRetry()}
          >
            {isRetrying ? "Retrying..." : errorDetails.retryLabel}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function NotAnalyzed({ capturedAt }: { capturedAt: string | null }) {
  return (
    <section className="rounded-[24px] border border-white/10 bg-[#0D1520] p-5">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#86B2C0]">Not analyzed yet</p>
      <h2 className="mt-1.5 text-lg font-extrabold tracking-tight text-white">Scan again to identify this</h2>
      <p className="mt-2 text-xs leading-5 text-[#8BA9C4]">
        The frame is here, but no result is attached yet.
      </p>
      {capturedAt ? <p className="mt-2 text-[11px] text-[#6E90AE]">Captured {capturedAt}</p> : null}
    </section>
  );
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const listener = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener?.("change", listener);
    return () => mq.removeEventListener?.("change", listener);
  }, []);

  return reduced;
}

function getDatasetSourceUrls(evidence: string[]) {
  const urls = new Set<string>();

  for (const item of evidence) {
    const matches = item.match(/https:\/\/[^\s)]+/g) ?? [];
    for (const match of matches) {
      if (match.includes("huggingface.co/datasets/")) {
        urls.add(match);
      }
    }
  }

  return [...urls].slice(0, 3);
}

function getScanState(state: unknown): ScanAnalysisState | null {
  if (isScanAnalysisState(state)) {
    return state;
  }

  if (isCapturedFrame(state)) {
    return { frame: state };
  }

  return readLatestScanState();
}

function isScanAnalysisState(value: unknown): value is ScanAnalysisState {
  return typeof value === "object" && value !== null && "frame" in value && isCapturedFrame(value.frame);
}

function isCapturedFrame(value: unknown): value is CapturedFrame {
  return (
    typeof value === "object" &&
    value !== null &&
    "imageBase64" in value &&
    "capturedAt" in value &&
    typeof value.imageBase64 === "string" &&
    typeof value.capturedAt === "string"
  );
}
