import { useEffect, useRef } from "react";
import type { PhotoRelationship, ScanPhoto, SelectedPartReference } from "../../types";
import { PHOTO_LABEL_TEXT } from "../../lib/photoLabels";
import { photoRelationshipDescription, photoRelationshipOrUnknown, photoRelationshipScopeDescription } from "../../lib/photoRelationship";

export function PhotoEvidenceStrip({ photos, photoRelationship, pipelineVersion, selectedId, selectedPart, preview, onSelect }: { photos?: ScanPhoto[]; photoRelationship?: PhotoRelationship; pipelineVersion?: string | null; selectedId?: string; selectedPart?: SelectedPartReference; preview?: boolean; onSelect: (id: string) => void }) {
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (preview && opener.current) {
      opener.current.focus();
      opener.current = null;
    }
  }, [preview]);
  const noDetail = selectedPart?.correctedAt && !selectedPart.cropPhotoId && !selectedPart.previousCropPhotoId;
  const changeNotice = noDetail ? <p className="bg-slate-950 p-2 text-sm text-amber-100">The selected area changed. Moving the box does not update the saved answer.</p> : null;
  if (!photos?.length) return changeNotice;
  const previous = selectedPart?.previousCropPhotoId;
  const cropId = selectedPart?.cropPhotoId ?? previous;
  const cropIndex = selectedPart?.photoId === photos[0].id ? photos.findIndex(photo => photo.id === cropId) : -1;
  const pairedCrop = cropIndex === 1 && photos.length === 2;
  const relationship = photoRelationshipOrUnknown(photoRelationship);
  const scope = photoRelationshipScopeDescription(relationship, pipelineVersion);
  return <nav aria-label="Inspection photos" className="relative z-10 flex shrink-0 flex-col gap-2 border-y border-white/15 bg-slate-950 p-2 text-white">
    <div className={preview ? "mx-auto grid w-full max-w-2xl grid-cols-2 gap-2" : "flex gap-2 overflow-x-auto"}>
      {photos.map((photo, index) => <button type="button" key={photo.id} aria-pressed={preview ? undefined : selectedId === photo.id || (!selectedId && index === 0)}
        onClick={(event) => {
          if (preview) opener.current = event.currentTarget;
          onSelect(photo.id);
        }}
        className={preview ? "min-w-0 rounded-xl border border-white/25 bg-white/5 p-2 text-sm font-semibold last:border-cyan-300/60 last:text-cyan-100" : "min-w-28 rounded-lg border border-white/25 p-2 text-left text-xs aria-pressed:border-white aria-pressed:bg-slate-700"}>
        <img src={photo.imageBase64} alt="" className={preview ? "mb-1 h-[clamp(76px,16dvh,160px)] w-full rounded object-contain" : "mb-1 h-12 w-full rounded object-contain"} />
        {index + 1}. {index === cropIndex && previous ? "Earlier crop" : preview && index === cropIndex ? "Selected area" : PHOTO_LABEL_TEXT[photo.label]}
      </button>)}
    </div>
    {changeNotice}
    {cropIndex > 0 && previous ? <p className="text-sm leading-snug text-amber-100">Photo {cropIndex + 1} shows the earlier selection on Photo 1. Moving the box does not update the saved answer.</p>
      : cropIndex > 0 ? <p className="text-xs leading-relaxed text-slate-200">Photo {cropIndex + 1} is a crop of Photo 1. {preview ? "Tap either photo to inspect it." : "Both show the same camera angle."}</p> : null}
    {!pairedCrop && photos.length > 1 ? <div className="text-xs leading-relaxed text-slate-200" aria-label="Photo relationship">
      {cropIndex > 0 ? <p>The relationship below applies to the original photos.</p> : null}
      <p><strong>{relationship === "unknown" ? "Photo relationship:" : "User-reported photo relationship:"}</strong> {photoRelationshipDescription(relationship)}</p>
      {scope ? <p>{scope}</p> : null}
    </div> : null}
  </nav>;
}
