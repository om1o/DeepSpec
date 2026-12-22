export function ScannerHUD({ isAnalyzing }: { isAnalyzing: boolean }) {
  return (
    <div className="scanner-hud" style={{ top: "max(52px, calc(env(safe-area-inset-top) + 52px))", left: 16 }}>
      <span className="scanner-hud-dot" />
      {isAnalyzing ? "READING" : "READY"}
    </div>
  );
}

type ScannerControlsProps = {
  cropBoxEnabled: boolean;
  isAnalyzing: boolean;
  isShutterDisabled: boolean;
  onFlip: () => void;
  onGallery: () => void;
  onShutter: () => void;
};

/**
 * Bottom live-camera controls. The Upload / Gallery button is ALWAYS visibly
 * rendered and clickable regardless of whether the manual CropBox overlay is enabled.
 */
export function ScannerControls({
  cropBoxEnabled,
  isAnalyzing,
  isShutterDisabled,
  onFlip,
  onGallery,
  onShutter,
}: ScannerControlsProps) {
  return (
    <div
      className={`fixed bottom-0 left-0 right-0 z-40 flex items-center justify-between px-4 pb-[max(28px,env(safe-area-inset-bottom))] pt-4 sm:px-8 ${cropBoxEnabled ? "pointer-events-none" : ""}`}
    >
      <button
        type="button"
        aria-label="Open gallery"
        data-testid="scanner-upload-button"
        title="Upload photo"
        onClick={onGallery}
        disabled={isAnalyzing}
        className="pointer-events-auto inline-flex h-12 items-center gap-2 rounded-full px-4 text-xs font-bold tracking-wide text-white transition-colors hover:bg-slate-900/80 active:scale-[0.98] disabled:opacity-40"
        style={{
          background: "rgba(7,16,30,0.72)",
          border: "1px solid rgba(255,255,255,0.20)",
          backdropFilter: "blur(16px)",
          boxShadow: "0 10px 26px rgba(2,6,23,0.40)",
        }}
      >
        <svg width="18" height="18" viewBox="0 0 22 22" fill="none" aria-hidden="true" className="shrink-0">
          <rect x="2" y="5" width="18" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="7.5" cy="10.5" r="1.5" fill="currentColor" />
          <path d="M2 15l4-4 3 3 4-5 7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7 5V3.5A1.5 1.5 0 018.5 2h5A1.5 1.5 0 0115 3.5V5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span aria-hidden="true">Upload</span>
      </button>

      {!cropBoxEnabled ? (
        <div className="flex items-center justify-center" style={{ width: 86, height: 86 }}>
          <div className="flex items-center justify-center rounded-full" style={{ width: 86, height: 86, background: "rgba(114,190,220,0.09)", border: "1px solid rgba(168,220,240,0.34)", boxShadow: "0 0 24px rgba(124,204,235,0.22)" }}>
            <button
              type="button"
              aria-label="Scan now"
              onClick={onShutter}
              disabled={isShutterDisabled}
              className="grid place-items-center rounded-full disabled:opacity-40"
              style={{
                width: 68,
                height: 68,
                border: "1.5px solid rgba(168, 220, 240, 0.78)",
                background: "rgba(114, 190, 220, 0.14)",
                color: "#C9EAFF",
                boxShadow: "0 0 26px rgba(124,204,235,0.42), inset 0 0 12px rgba(124,204,235,0.16)",
                animation: "ds-btn-pulse 2.4s ease-in-out infinite",
              }}
            >
              <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
                <circle cx="13" cy="13" r="5" fill="currentColor" opacity="0.90" />
                <circle cx="13" cy="13" r="10" stroke="currentColor" strokeWidth="1.8" opacity="0.45" />
                <path d="M9 3.5C9 3.5 10.8 2 13 2s4 1.5 4 1.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.6" />
              </svg>
            </button>
          </div>
        </div>
      ) : (
        <div className="pointer-events-none h-12 w-36 shrink-0" aria-hidden="true" />
      )}

      <button
        type="button"
        aria-label="Switch camera"
        onClick={onFlip}
        disabled={isAnalyzing}
        className="pointer-events-auto grid size-12 place-items-center rounded-full text-white transition-colors hover:bg-slate-900/80 active:scale-[0.98] disabled:opacity-40"
        style={{
          background: "rgba(7,16,30,0.72)",
          border: "1px solid rgba(255,255,255,0.20)",
          backdropFilter: "blur(16px)",
          boxShadow: "0 10px 26px rgba(2,6,23,0.40)",
        }}
      >
        <svg width="20" height="20" viewBox="0 0 22 22" fill="none" aria-hidden="true">
          <path d="M7 4H15M15 4L12 1M15 4L12 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15 18H7M7 18L10 21M7 18L10 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}
