import { SCAN_PHOTO_LABELS, type PhotoRelationship, type ScanPhoto, type ScanPhotoLabel, type ShopVehicleContext, type VisualFocusBox } from "../../types";
import { photoRelationshipDescription, photoRelationshipOrUnknown } from "../../lib/photoRelationship";
import { vehicleContextDetails, vehicleDisplayName } from "../../lib/vehicleContext";
import { PHOTO_LABEL_TEXT } from "../../lib/photoLabels";
import { Link } from "react-router-dom";
import { useRef, useState, type ReactNode } from "react";
import { FocusAreaEditor } from "../result/FocusAreaEditor";
import type { RequestedEvidenceGuide } from "../../types/inspectionComparison";

export function RequestedEvidenceCaptureGuide({ guide }: { guide: RequestedEvidenceGuide }) {
  return <section aria-label="AI-suggested next photo" className="space-y-2 rounded border border-white/20 p-3">
    <h3 className="font-semibold">AI-suggested next photo{guide.kind === "marking" ? ": label or marking" : ""}</h3>
    <p className="whitespace-pre-wrap break-words">{guide.request}</p>
    <p className="font-semibold">Why this was requested</p>
    <p className="whitespace-pre-wrap break-words">{guide.purpose}</p>
    <p className="text-sm text-slate-300">Only your new photos will be analyzed. The earlier original stays a separate reference. Collecting a photo does not mean the request has been resolved.</p>
  </section>;
}

export function PhotoGroupReview({ photos, photoRelationship, busy, message, componentMapId, savedForComponent, vehicleContext, referenceNode, requestedEvidence, savedActionLabel, allowPartSelection, onChange, onRelationshipChange, onAdd, onAnalyze, onClose, onDiscard }: {
  photos: ScanPhoto[]; busy: boolean; message: string | null;
  photoRelationship?: PhotoRelationship;
  componentMapId?: string; savedForComponent?: boolean;
  vehicleContext?: ShopVehicleContext | null;
  referenceNode?: ReactNode; savedActionLabel?: string;
  requestedEvidence?: RequestedEvidenceGuide;
  allowPartSelection?: boolean;
  onChange: (photos: ScanPhoto[]) => void; onAdd: () => void; onAnalyze: (area?: VisualFocusBox) => void;
  onRelationshipChange: (relationship: PhotoRelationship) => void;
  onClose: () => void; onDiscard: () => void;
}) {
  const [editing, setEditing] = useState<ScanPhoto | null>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const singleUpload = allowPartSelection && photos.length === 1;
  const car = vehicleDisplayName(vehicleContext);
  const firstOnly = photos.length > 1 && photoRelationshipOrUnknown(photoRelationship) !== "same_part_or_area";
  const analyze = <button type="button" disabled={busy} onClick={() => onAnalyze()} className="min-h-11 rounded-lg bg-white px-3 py-2 text-sm font-bold text-slate-950 disabled:opacity-40">{savedActionLabel ?? (savedForComponent ? "Finish component link" : `Analyze ${photos.length} ${photos.length === 1 ? "photo" : "photos"}`)}</button>;
  if (allowPartSelection && editing && editing.id === photos[0]?.id && editing.imageBase64 === photos[0].imageBase64) {
    const cancel = () => {
      if (busy) return;
      setEditing(null);
      requestAnimationFrame(() => chooseButton.current?.focus());
    };
    return <dialog aria-label="Choose a part" aria-modal="true" className="fixed inset-0 z-[75] m-0 h-full max-h-none w-full max-w-none overflow-y-auto border-0 bg-slate-950 p-4 text-white"
      ref={dialog => {
        if (!dialog || dialog.open) return;
        if (dialog.showModal) dialog.showModal();
        else dialog.open = true;
      }}
      onCancel={event => { event.preventDefault(); cancel(); }}
      onKeyDown={event => {
        if (event.key !== "Tab") return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>("input,button");
        const first = controls[0], last = controls[controls.length - 1];
        if (event.target === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}>
      <fieldset disabled={busy} className="mx-auto min-w-0 max-w-xl">
        <h2 className="text-xl font-bold">Choose a part</h2>
        <p className="mb-3 mt-1 text-sm text-slate-300">Draw a box around the part or use the sliders.{photos.length > 1 ? " Your other photos stay in the scan." : ""}</p>
        <FocusAreaEditor uploadImage={editing.imageBase64} box={{ x: 0.25, y: 0.25, width: 0.5, height: 0.5, confidence: 0 }}
          onApply={onAnalyze} onCancel={cancel} />
        {message ? <p role="status" className="mt-3 text-sm">{message}</p> : null}
      </fieldset>
    </dialog>;
  }
  return <section role="dialog" aria-modal="true" aria-label="Review inspection photos" className="fixed inset-0 z-[75] overflow-y-auto bg-slate-950 p-5 text-white">
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold">Inspection photos</h2><button type="button" disabled={busy} onClick={onClose} className="rounded border px-3 py-2">Keep draft and close</button></div>
      {requestedEvidence ? <RequestedEvidenceCaptureGuide guide={requestedEvidence} /> : null}
      <p className="text-sm text-slate-300">{requestedEvidence ? "Label each new photo and state whether the photos belong together."
        : photos.length === 1 ? "You can analyze one photo now. Extra views are optional."
          : "Photo 1 is the main view. Label each photo to describe what it shows."}</p>
      {photos.length > 1 ? <fieldset className="rounded border border-white/20 p-3">
        <legend className="px-1 font-semibold">How are these photos related?</legend>
        <select aria-label="Photo relationship" value={photoRelationshipOrUnknown(photoRelationship)} disabled={busy || savedForComponent || Boolean(savedActionLabel)} onChange={(event) => onRelationshipChange(event.target.value as PhotoRelationship)} className="mt-1 block w-full rounded bg-slate-800 p-2">
          <option value="unknown">Not sure / not stated</option>
          <option value="same_part_or_area">Same part or area of one car</option>
          <option value="independent">Independent examples</option>
        </select>
        <p className="mt-2 text-sm text-slate-300">{photoRelationshipDescription(photoRelationship)}</p>
        {photoRelationshipOrUnknown(photoRelationship) !== "same_part_or_area" ? <p className="mt-2 text-sm text-slate-300">The main identification, selected area and supplied car details or complaint apply to Photo 1. Other photos are separate evidence.</p> : null}
      </fieldset> : null}
      {referenceNode}
      {componentMapId ? <p className="rounded border border-white/20 p-3">This scan is linked to a component in your saved overview. The photo relationship is recorded separately. <Link to={`/result/${encodeURIComponent(componentMapId)}`} className="underline">Open component map</Link>{savedForComponent ? " The scan is already saved. Resume its link without running AI again." : ""}</p> : null}
      {vehicleContext ? <details className="rounded border border-white/20 [overflow-wrap:anywhere]">
        <summary className="min-h-11 cursor-pointer px-3 py-2 font-semibold">
          {firstOnly ? "Car details for Photo 1" : car ? "Car details" : "Car details saved with these photos"}
          {car && <span className="block truncate text-sm font-normal text-cyan-100">{car}</span>}
        </summary>
        <dl className="space-y-2 p-3 pt-0">{vehicleContextDetails(vehicleContext).map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd>{value}</dd></div>)}</dl>
      </details>
        : singleUpload ? null : <p className="text-sm text-slate-300">{vehicleContext === undefined && componentMapId ? "These older component photos use the saved overview's vehicle details." : "No vehicle details were saved with these photos. Analysis can describe visible features; vehicle-specific details need confirmation."}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{photos.map((photo, index) => <article key={photo.id} className="rounded-xl border border-white/20 p-3">
        {index === 0 && !singleUpload ? <p className="mb-2 text-sm font-semibold">Main photo · identification and component selection</p> : null}
        <img src={photo.imageBase64} alt={`Photo ${index + 1}: ${PHOTO_LABEL_TEXT[photo.label]}`} className="h-44 w-full rounded object-contain" />
        {index === 0 && allowPartSelection ? <div className={singleUpload ? "mt-3 grid grid-cols-2 gap-2" : "mt-3"}>
          {singleUpload ? analyze : null}
          <button type="button" ref={chooseButton} disabled={busy} onClick={() => setEditing(photo)}
            className="min-h-11 w-full rounded-lg border border-cyan-300/50 bg-cyan-300/10 px-2 py-2 text-sm font-bold text-cyan-100">Choose a part</button>
        </div> : null}
        <label className="mt-2 block">Photo {index + 1}<select aria-label={`Photo ${index + 1} view`} disabled={busy} value={photo.label} onChange={(event) => onChange(photos.map((item) => item.id === photo.id ? { ...item, label: event.target.value as ScanPhotoLabel } : item))} className="mt-1 block w-full rounded bg-slate-800 p-2">{SCAN_PHOTO_LABELS.map((label) => <option key={label} value={label}>{PHOTO_LABEL_TEXT[label]}</option>)}</select></label>
        {photos.length > 1 ? <button type="button" disabled={busy} onClick={() => onChange(photos.filter((item) => item.id !== photo.id))} className="mt-2 underline">Remove photo {index + 1}</button> : null}
        {index > 0 && !savedForComponent && !savedActionLabel ? <button type="button" disabled={busy} onClick={() => onChange([photo, ...photos.filter((item) => item.id !== photo.id)])} className="ml-3 mt-2 underline">Use photo {index + 1} as main photo</button> : null}
      </article>)}</div>
      {message ? <p role="status" className="rounded border border-white/20 p-3">{message}</p> : null}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy || photos.length >= 4} onClick={onAdd} className="rounded border px-4 py-3 disabled:opacity-40">Add another photo</button>
        {!singleUpload ? analyze : null}
        <button type="button" disabled={busy} onClick={onDiscard} className="rounded border px-4 py-3">Discard draft</button>
      </div>
      {singleUpload && !vehicleContext ? <p className="text-sm text-slate-300">Check the vehicle details before confirming fit.</p> : null}
      <p className="text-sm text-slate-300">{allowPartSelection
        ? "Your draft stays on this device until you discard it or clear browser data. Cloud save status is shown separately."
        : "Photos are saved on this device before analysis. Component and comparison drafts clear after their saved scan and links are complete. Other upload drafts stay until discarded; capture drafts clear after the inspection is saved on this device. Device settings can remove browser data. Cloud save status is shown separately."}</p>
    </div>
  </section>;
}
