import { SCAN_PHOTO_LABELS, type PhotoRelationship, type ScanPhoto, type ScanPhotoLabel, type ShopVehicleContext } from "../../types";
import { photoRelationshipDescription, photoRelationshipOrUnknown } from "../../lib/photoRelationship";
import { vehicleContextDetails } from "../../lib/vehicleContext";
import { PHOTO_LABEL_TEXT } from "../../lib/photoLabels";
import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import type { RequestedEvidenceGuide } from "../../types/inspectionComparison";

export function RequestedEvidenceCaptureGuide({ guide }: { guide: RequestedEvidenceGuide }) {
  return (
    <section aria-label="AI-suggested next photo" className="space-y-2 rounded-2xl border border-white/15 bg-white/[0.04] p-4">
      <h3 className="text-sm font-bold text-white">AI-suggested next photo{guide.kind === "marking" ? ": label or marking" : ""}</h3>
      <p className="whitespace-pre-wrap break-words text-sm text-white/90">{guide.request}</p>
      <p className="text-xs font-bold uppercase tracking-[0.1em] text-white/60">Why this was requested</p>
      <p className="whitespace-pre-wrap break-words text-sm text-white/80">{guide.purpose}</p>
      <p className="text-xs leading-5 text-slate-300">Only your new photos will be analyzed. The earlier original stays a separate reference. Collecting a photo does not mean the request has been resolved.</p>
    </section>
  );
}

function SelectChevron() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300"
    >
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PhotoGroupReview({
  photos,
  photoRelationship,
  busy,
  message,
  componentMapId,
  savedForComponent,
  vehicleContext,
  referenceNode,
  requestedEvidence,
  savedActionLabel,
  onChange,
  onRelationshipChange,
  onAdd,
  onAnalyze,
  onClose,
  onDiscard,
}: {
  photos: ScanPhoto[];
  busy: boolean;
  message: string | null;
  photoRelationship?: PhotoRelationship;
  componentMapId?: string;
  savedForComponent?: boolean;
  vehicleContext?: ShopVehicleContext | null;
  referenceNode?: ReactNode;
  savedActionLabel?: string;
  requestedEvidence?: RequestedEvidenceGuide;
  onChange: (photos: ScanPhoto[]) => void;
  onAdd: () => void;
  onAnalyze: () => void;
  onRelationshipChange: (relationship: PhotoRelationship) => void;
  onClose: () => void;
  onDiscard: () => void;
}) {
  const isSinglePhoto = photos.length === 1;
  const expandOptionsByDefault = photos.length > 1 || Boolean(componentMapId);

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label="Review inspection photos"
      className="fixed inset-0 z-[75] overflow-y-auto bg-[#07111c]/96 px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(20px,env(safe-area-inset-top))] text-white backdrop-blur-md"
    >
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-white">
              {isSinglePhoto ? "Review photo" : "Review photos"}
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              {requestedEvidence
                ? "Label each new photo and state whether the photos belong together."
                : "Ready to analyze, or add another angle for extra detail."}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="shrink-0 whitespace-nowrap rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/90 transition-colors hover:bg-white/10 disabled:opacity-40"
          >
            Keep draft and close
          </button>
        </div>

        {requestedEvidence ? <RequestedEvidenceCaptureGuide guide={requestedEvidence} /> : null}
        {referenceNode}

        <div className={`grid grid-cols-1 gap-3 ${isSinglePhoto ? "" : "sm:grid-cols-2"}`}>
          {photos.map((photo, index) => (
            <article
              key={photo.id}
              className="overflow-hidden rounded-2xl border border-white/12 bg-[#0e1c2a] p-3 shadow-[0_12px_30px_rgba(0,6,14,0.35)]"
            >
              <div className="relative overflow-hidden rounded-xl bg-[#050c14]">
                <img
                  src={photo.imageBase64}
                  alt={`Photo ${index + 1}: ${PHOTO_LABEL_TEXT[photo.label]}`}
                  className={`${isSinglePhoto ? "max-h-72 min-h-48" : "h-44"} w-full object-contain`}
                />
                {index === 0 ? (
                  <span className="absolute left-2.5 top-2.5 rounded-full border border-white/15 bg-slate-950/80 px-2.5 py-1 text-[11px] font-semibold text-sky-100 backdrop-blur-sm">
                    Main photo
                  </span>
                ) : null}
              </div>

              <div className="mt-3 flex flex-nowrap items-center justify-between gap-2.5">
                <label
                  htmlFor={`photo-view-select-${photo.id}`}
                  className="shrink-0 whitespace-nowrap text-xs font-semibold text-slate-300"
                >
                  Photo {index + 1}
                </label>
                <div className="relative flex min-w-0 flex-1 items-center">
                  <select
                    id={`photo-view-select-${photo.id}`}
                    aria-label={`Photo ${index + 1} view`}
                    disabled={busy}
                    value={photo.label}
                    onChange={(event) => onChange(photos.map((item) => item.id === photo.id ? { ...item, label: event.target.value as ScanPhotoLabel } : item))}
                    className="h-9 w-full appearance-none truncate rounded-full border border-white/15 bg-[#07121d] pl-3.5 pr-8 text-xs font-semibold text-white outline-none transition-colors focus:border-sky-300/60 disabled:opacity-50"
                  >
                    {SCAN_PHOTO_LABELS.map((label) => (
                      <option key={label} value={label}>{PHOTO_LABEL_TEXT[label]}</option>
                    ))}
                  </select>
                  <SelectChevron />
                </div>
              </div>

              {photos.length > 1 ? (
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onChange(photos.filter((item) => item.id !== photo.id))}
                    className="font-medium underline decoration-white/30 underline-offset-4 hover:text-white disabled:opacity-40"
                  >
                    Remove photo {index + 1}
                  </button>
                  {index > 0 && !savedForComponent && !savedActionLabel ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onChange([photo, ...photos.filter((item) => item.id !== photo.id)])}
                      className="font-medium underline decoration-white/30 underline-offset-4 hover:text-white disabled:opacity-40"
                    >
                      Use photo {index + 1} as main photo
                    </button>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
        </div>

        {message ? (
          <p role="status" className="rounded-xl border border-sky-300/25 bg-sky-400/10 px-3.5 py-2.5 text-sm text-sky-100">
            {message}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onAnalyze}
            className="min-h-11 flex-1 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-slate-950 shadow-[0_8px_22px_rgba(0,0,0,0.28)] transition-colors hover:bg-slate-100 disabled:opacity-40 sm:flex-none"
          >
            {savedActionLabel ?? (savedForComponent ? "Finish component link" : `Analyze ${photos.length} ${photos.length === 1 ? "photo" : "photos"}`)}
          </button>
          <button
            type="button"
            disabled={busy || photos.length >= 4}
            onClick={onAdd}
            className="min-h-11 rounded-full border border-white/18 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-40"
          >
            + Add another angle
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onDiscard}
            className="min-h-11 rounded-full border border-white/12 px-4 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white disabled:opacity-40"
          >
            Discard draft
          </button>
        </div>

        <details
          open={expandOptionsByDefault}
          className="group rounded-2xl border border-white/12 bg-white/[0.03] px-4 py-3"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-slate-300 hover:text-white [&::-webkit-details-marker]:hidden">
            <span>More options</span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className="shrink-0 text-slate-400 transition-transform group-open:rotate-180"
            >
              <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>

          <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
            {photos.length > 1 ? (
              <fieldset className="space-y-2 rounded-xl border border-white/12 bg-[#0a1622] p-3">
                <legend className="px-1 text-xs font-semibold text-slate-200">How are these photos related?</legend>
                <div className="relative flex flex-nowrap items-center">
                  <select
                    aria-label="Photo relationship"
                    value={photoRelationshipOrUnknown(photoRelationship)}
                    disabled={busy || savedForComponent || Boolean(savedActionLabel)}
                    onChange={(event) => onRelationshipChange(event.target.value as PhotoRelationship)}
                    className="h-10 w-full appearance-none truncate rounded-xl border border-white/15 bg-[#07121d] pl-3.5 pr-9 text-sm font-medium text-white outline-none focus:border-sky-300/60 disabled:opacity-50"
                  >
                    <option value="unknown">Not sure / not stated</option>
                    <option value="same_part_or_area">Same part or area of one car</option>
                    <option value="independent">Independent examples</option>
                  </select>
                  <SelectChevron />
                </div>
                <p className="text-xs leading-5 text-slate-300">{photoRelationshipDescription(photoRelationship)}</p>
                {photoRelationshipOrUnknown(photoRelationship) !== "same_part_or_area" ? (
                  <p className="text-xs leading-5 text-slate-300">
                    The main identification, selected area and supplied car details or complaint apply to Photo 1. Other photos are separate evidence.
                  </p>
                ) : null}
              </fieldset>
            ) : null}

            {componentMapId ? (
              <p className="rounded-xl border border-white/12 bg-[#0a1622] p-3 text-xs leading-5 text-slate-200">
                This scan is linked to a component in your saved overview. The photo relationship is recorded separately.{" "}
                <Link to={`/result/${encodeURIComponent(componentMapId)}`} className="font-semibold underline">
                  Open component map
                </Link>
                {savedForComponent ? " The scan is already saved. Resume its link without running AI again." : ""}
              </p>
            ) : null}

            {vehicleContext ? (
              <div className="rounded-xl border border-white/12 bg-[#0a1622] p-3">
                <p className="text-xs font-semibold text-white">
                  {photos.length > 1 && photoRelationshipOrUnknown(photoRelationship) !== "same_part_or_area"
                    ? "Car details for Photo 1"
                    : "Car details saved with these photos"}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  {vehicleContextDetails(vehicleContext).map(([label, value]) => (
                    <div key={label}>
                      <dt className="font-semibold text-slate-400">{label}</dt>
                      <dd className="text-white">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : (
              <p className="text-xs leading-5 text-slate-400">
                {vehicleContext === undefined && componentMapId
                  ? "These older component photos use the saved overview's vehicle details."
                  : "No vehicle details saved with this draft. Analysis describes visible features; vehicle-specific details need confirmation."}
              </p>
            )}

            <p className="text-xs leading-5 text-slate-400">
              Photos are saved on this device before analysis so you can return safely.
            </p>
          </div>
        </details>
      </div>
    </section>
  );
}
