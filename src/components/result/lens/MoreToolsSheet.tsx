import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Flag, Share2 } from "lucide-react";
import { fitmentStatusLabel, getFitmentStatus } from "../../../lib/shopFitmentContext";
import { buildScanReport, downloadTextFile, getScanReportFilename } from "../../../services/report";
import type { Lookup, Rating, ScanAnalysisState } from "../../../types";
import { IntakeDraft } from "../IntakeDraft";
import { PhotoReviewPanel } from "../PhotoReviewPanel";
import { ConditionEvidenceReview } from "../ConditionEvidenceReview";
import { ObservationAreaReview, type ObservationAreaSelection } from "../ObservationAreaReview";
import { ComponentMapReview } from "../ComponentMapReview";
import { PartInspectionForm } from "../PartInspectionForm";
import { ServiceRecordLog } from "../ServiceRecordLog";
import { ScanComparisonReview } from "../ScanComparisonReview";
import { RequestedEvidenceHistory } from "../RequestedEvidenceHistory";
import { DiagnosticReportReview } from "../DiagnosticReportReview";
import { ModelRecallReview } from "../ModelRecallReview";
import { InspectionReportExport } from "../InspectionReportExport";
import { TrainingConsentPanel } from "../TrainingConsentPanel";
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../../ui/primitives";

export type MoreToolsTab = "feedback" | "inspection" | "recalls" | "export";

type MoreToolsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: MoreToolsTab;
  onTabChange: (tab: MoreToolsTab) => void;
  scanState: ScanAnalysisState | null;
  lookup: Lookup | null;
  inspectionLookup: Lookup | null;
  locallySavedLookup: Lookup | null;
  datasetSourceUrls: string[];
  saveError: string | null;
  retrySaveLabel: string;
  retryInProgress: boolean;
  hasPendingRetryResult: boolean;
  hasSelectionRetry: boolean;
  observationAreaSelection?: ObservationAreaSelection;
  onReviewObservation: (selection: ObservationAreaSelection) => void;
  requestedMeasurementIntent?: { id: number; lookup: Lookup };
  onRecordMeasurement: () => void;
  onSelectPhoto: (photoId: string) => void;
  onRating: (rating: Rating) => void;
  onCorrectionChange: (correction: string) => void;
  onRetrySave: () => void;
  onInspectionSaved: (saved: Lookup) => void;
};

export function MoreToolsSheet({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  scanState,
  lookup,
  inspectionLookup,
  locallySavedLookup,
  datasetSourceUrls,
  saveError,
  retrySaveLabel,
  retryInProgress,
  hasPendingRetryResult,
  hasSelectionRetry,
  observationAreaSelection,
  onReviewObservation,
  requestedMeasurementIntent,
  onRecordMeasurement,
  onSelectPhoto,
  onRating,
  onCorrectionChange,
  onRetrySave,
  onInspectionSaved,
}: MoreToolsSheetProps) {
  const inspectionActionsDisabled =
    retryInProgress || hasPendingRetryResult || Boolean(saveError || hasSelectionRetry);

  const pendingPhotoFocusRef = useRef<string | null>(null);

  function handleSelectPhotoAndClose(photoId: string) {
    pendingPhotoFocusRef.current = photoId;
    onOpenChange(false);
    onSelectPhoto(photoId);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        aria-label="Shop and inspection tools"
        onCloseAutoFocus={(event) => {
          if (pendingPhotoFocusRef.current) {
            event.preventDefault();
            const photoId = pendingPhotoFocusRef.current;
            pendingPhotoFocusRef.current = null;
            onSelectPhoto(photoId);
          }
        }}
      >
        <SheetHeader>
          <SheetTitle>Shop &amp; inspection tools</SheetTitle>
          <SheetDescription>
            Feedback, technician records, fitment checks, recalls, and report exports.
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col px-5 pt-4">
          <Tabs
            value={activeTab}
            onValueChange={(value) => onTabChange(value as MoreToolsTab)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabsList aria-label="Tool categories" className="shrink-0 grid grid-cols-4">
              <TabsTrigger value="feedback">Feedback</TabsTrigger>
              <TabsTrigger value="inspection">Inspection</TabsTrigger>
              <TabsTrigger value="recalls">Fitment</TabsTrigger>
              <TabsTrigger value="export">Export</TabsTrigger>
            </TabsList>

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1 pb-6">
              <TabsContent value="feedback" className="mt-0 space-y-3">
                {lookup ? (
                  <TrustControl
                    lookup={lookup}
                    onCorrectionChange={onCorrectionChange}
                    onRating={onRating}
                    saveFailed={Boolean(saveError)}
                    retrySaveLabel={retrySaveLabel}
                    onRetrySave={onRetrySave}
                  />
                ) : (
                  <p className="rounded-2xl border border-white/10 bg-[#0D1520] p-4 text-xs leading-5 text-[#8BA9C4]">
                    Save this scan to leave feedback, notes, or open an intake draft.
                  </p>
                )}

                {inspectionLookup ? <IntakeDraft lookup={inspectionLookup} /> : null}

                <Link
                  className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-white/12 bg-[#0D1520] px-4 py-3 text-center text-xs font-semibold text-[#D4E4F0] transition-colors hover:border-white/25 hover:text-white"
                  to={`/early-access${lookup ? `?scan=${encodeURIComponent(lookup.id)}` : ""}#feedback`}
                >
                  <Flag className="size-3.5 text-[#8BA9C4]" aria-hidden />
                  Report a result or AR problem
                </Link>
              </TabsContent>

              <TabsContent value="inspection" className="mt-0 space-y-3">
                {scanState ? (
                  <PhotoReviewPanel scan={scanState} onSelectPhoto={handleSelectPhotoAndClose} />
                ) : null}

                {inspectionLookup ? (
                  <>
                    <ConditionEvidenceReview
                      lookup={inspectionLookup}
                      onReviewObservation={onReviewObservation}
                      disabled={!locallySavedLookup || inspectionActionsDisabled}
                      onRecordMeasurement={onRecordMeasurement}
                      onSelectPhoto={handleSelectPhotoAndClose}
                    />
                    <ObservationAreaReview
                      lookup={inspectionLookup}
                      selection={observationAreaSelection}
                      disabled={inspectionActionsDisabled}
                    />
                    <ComponentMapReview key={`component-map:${inspectionLookup.id}`} lookup={inspectionLookup} />
                    <PartInspectionForm
                      key={inspectionLookup.id}
                      lookup={inspectionLookup}
                      onSaved={onInspectionSaved}
                    />
                    <ServiceRecordLog
                      key={`service-log:${inspectionLookup.id}`}
                      lookup={inspectionLookup}
                      requestedMeasurementIntent={requestedMeasurementIntent}
                      disabled={inspectionActionsDisabled}
                    />
                    <ScanComparisonReview
                      key={`comparison:${inspectionLookup.id}`}
                      lookup={inspectionLookup}
                      disabled={hasPendingRetryResult || Boolean(saveError || hasSelectionRetry)}
                    />
                    <RequestedEvidenceHistory
                      key={`requested-history:${inspectionLookup.id}`}
                      lookup={inspectionLookup}
                      disabled={hasPendingRetryResult || Boolean(saveError || hasSelectionRetry)}
                    />
                    <DiagnosticReportReview
                      key={`diagnostics:${inspectionLookup.id}`}
                      lookup={inspectionLookup}
                      disabled={hasPendingRetryResult || Boolean(saveError || hasSelectionRetry)}
                    />
                  </>
                ) : (
                  <p className="rounded-2xl border border-white/10 bg-[#0D1520] p-4 text-xs leading-5 text-[#8BA9C4]">
                    Save this scan to record technician inspections, measurements, and service history.
                  </p>
                )}
              </TabsContent>

              <TabsContent value="recalls" className="mt-0 space-y-3">
                {scanState?.result ? (
                  <section
                    aria-label="Replacement fitment"
                    className="rounded-2xl border border-white/10 bg-[#0D1520] p-4 text-sm"
                  >
                    <h2 className="font-bold text-white">Replacement fitment</h2>
                    <p className="mt-1 text-[#D4E4F0]">
                      {fitmentStatusLabel(getFitmentStatus(scanState.result, scanState.vehicleContext))}.
                    </p>
                    <p className="mt-1.5 text-xs leading-5 text-[#8BA9C4]">
                      Before ordering, check the exact part number and required vehicle options in an authorized OEM or
                      licensed parts catalog. A VIN, photo label, or AI answer alone does not verify fitment.
                    </p>
                  </section>
                ) : null}

                {scanState ? <ModelRecallReview vehicleContext={scanState.vehicleContext} /> : null}
              </TabsContent>

              <TabsContent value="export" className="mt-0 space-y-3">
                {inspectionLookup ? (
                  <>
                    <ReportActions lookup={inspectionLookup} />
                    <InspectionReportExport
                      key={`report:${inspectionLookup.id}`}
                      lookupId={inspectionLookup.id}
                      disabled={hasPendingRetryResult || Boolean(saveError || hasSelectionRetry)}
                    />
                    <TrainingConsentPanel key={`consent:${inspectionLookup.id}`} scanId={inspectionLookup.id} />
                  </>
                ) : (
                  <p className="rounded-2xl border border-white/10 bg-[#0D1520] p-4 text-xs leading-5 text-[#8BA9C4]">
                    Save this scan to share reports, export inspection records, or manage training consent.
                  </p>
                )}

                {datasetSourceUrls.length > 0 ? <SourceFinePrint urls={datasetSourceUrls} /> : null}
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function TrustControl({
  lookup,
  onCorrectionChange,
  onRating,
  saveFailed,
  retrySaveLabel,
  onRetrySave,
}: {
  lookup: Lookup;
  onCorrectionChange: (correction: string) => void;
  onRating: (rating: Rating) => void;
  saveFailed: boolean;
  retrySaveLabel: string;
  onRetrySave: () => void;
}) {
  const [showWhy, setShowWhy] = useState(false);
  const trusted = lookup.rating === "up";
  const flagged = lookup.rating === "down";

  return (
    <section
      className="rounded-2xl border border-white/10 bg-[#0D1520] p-4"
      data-testid="trust-control"
    >
      <p className="text-sm font-bold text-white">Do you trust this scan?</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={`min-h-10 rounded-full px-4 py-2 text-xs font-bold transition-colors ${
            trusted
              ? "bg-[#5C8F76] text-white"
              : "border border-white/12 bg-white/[0.05] text-[#D4E4F0] hover:bg-white/[0.1]"
          }`}
          onClick={() => {
            onRating("up");
            setShowWhy(false);
          }}
        >
          Yes
        </button>
        <button
          type="button"
          className={`min-h-10 rounded-full px-4 py-2 text-xs font-bold transition-colors ${
            flagged || showWhy
              ? "bg-[#4E6E92] text-white"
              : "border border-white/12 bg-white/[0.05] text-[#D4E4F0] hover:bg-white/[0.1]"
          }`}
          onClick={() => {
            onRating("down");
            setShowWhy(true);
          }}
        >
          Why or why not
        </button>
      </div>
      {showWhy || flagged ? (
        <label className="mt-3 block">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#8BA9C4]">
            Tell us what&apos;s off (or right)
          </span>
          <textarea
            aria-label="Why or why not"
            className="mt-2 min-h-20 w-full resize-none rounded-xl border border-white/15 bg-[#080B10] p-3 text-sm leading-6 text-white outline-none placeholder:text-[#6E90AE] focus:border-[#86B2C0]"
            maxLength={240}
            onChange={(event) => onCorrectionChange(event.target.value)}
            placeholder="Example: it's actually a coolant cap, not a brake fluid cap"
            value={lookup.correction ?? ""}
          />
        </label>
      ) : null}
      <p className="mt-3 text-xs leading-5 text-[#8BA9C4]">
        {saveFailed
          ? "Feedback is not saved. Keep this page open or copy your text before leaving."
          : "Feedback is saved with this scan."}{" "}
        Using it for model training requires separate permission.
      </p>
      {saveFailed ? (
        <Button variant="secondary" size="sm" onClick={onRetrySave} className="mt-3">
          {retrySaveLabel}
        </Button>
      ) : null}
    </section>
  );
}

function ReportActions({ lookup }: { lookup: Lookup }) {
  const [status, setStatus] = useState<string | null>(null);

  async function handleShare() {
    const report = buildScanReport(lookup);
    try {
      if (navigator.share) {
        await navigator.share({ title: `Deep Spec: ${lookup.trainingLabel}`, text: report });
        setStatus("Report shared.");
        return;
      }
      await navigator.clipboard.writeText(report);
      setStatus("Report copied to clipboard.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      setStatus("This browser won't share. Export instead.");
    }
  }

  function handleDownload() {
    downloadTextFile(getScanReportFilename(lookup), buildScanReport(lookup));
    setStatus("Report downloaded.");
  }

  return (
    <section data-testid="report-actions" className="rounded-2xl border border-white/10 bg-[#0D1520] p-4">
      <p className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-[#8BA9C4]">Scan report</p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" size="md" onClick={() => void handleShare()}>
          <Share2 className="size-4" aria-hidden />
          Share
        </Button>
        <Button variant="secondary" size="md" onClick={handleDownload}>
          <Download className="size-4" aria-hidden />
          Export
        </Button>
      </div>
      {status ? <p className="mt-2.5 text-xs font-medium text-[#AAC9D3]">{status}</p> : null}
    </section>
  );
}

function SourceFinePrint({ urls }: { urls: string[] }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-[#0D1520] p-4 text-xs leading-5 text-[#8BA9C4]">
      <p className="text-[11px] font-bold uppercase tracking-[0.12em]">Dataset sources</p>
      <div className="mt-2 space-y-1">
        {urls.map((url, index) => (
          <a
            key={url}
            className="block truncate text-[#AAC9D3] underline decoration-white/25 underline-offset-4 hover:text-white"
            href={url}
            rel="noreferrer"
            target="_blank"
          >
            Hugging Face source {index + 1}
          </a>
        ))}
      </div>
    </section>
  );
}
