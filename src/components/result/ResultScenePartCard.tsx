import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, MessageSquare, RefreshCw, ScanSearch, Sparkles } from "lucide-react";
import { getAccountScope, isAccountScopeCurrent } from "../../lib/accountScope";
import { getAIErrorMessage } from "../../services/aiService";
import { getCloudSyncStatus, syncLookupToCloud } from "../../services/cloudSync";
import { analyzeScenePart, buildInstantPartScanState } from "../../services/scenePart";
import { createLookup, getLookup } from "../../services/storage";
import type { IsolatedObject, ScanAnalysisState } from "../../types";
import { Badge, Button } from "../ui/primitives";

type Props = {
  scan: ScanAnalysisState;
  object: IsolatedObject;
  parentId?: string;
  partIndex?: number;
  totalParts?: number;
  disabled: boolean;
  isIsolating?: boolean;
  onRetryCutout?: () => void;
  onBack: () => void;
};

export function ResultScenePartCard({
  scan,
  object,
  parentId,
  partIndex,
  totalParts,
  disabled,
  isIsolating = false,
  onRetryCutout,
  onBack,
}: Props) {
  const navigate = useNavigate();
  const [busyMode, setBusyMode] = useState<"instant" | "rescan" | null>(null);
  const [failedMask, setFailedMask] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [scope] = useState(getAccountScope);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const pending = useRef<Awaited<ReturnType<typeof analyzeScenePart>>>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const hasCutout =
    object.focusMode !== "crop" &&
    object.focusMode !== "full_frame" &&
    Boolean(object.isolatedImageBase64) &&
    object.isolatedImageBase64 !== failedMask;

  const categoryLabel =
    object.category && object.category !== "unknown"
      ? object.category.replace(/_/g, " ")
      : null;

  async function openPartChat(mode: "instant" | "rescan") {
    const current = () => mounted.current && isAccountScopeCurrent(scope);
    if (disabled || inFlight.current || !current()) return;
    inFlight.current = true;
    setBusyMode(mode);
    setError("");

    try {
      if (mode === "instant") {
        const instant = await buildInstantPartScanState(scan, object, parentId);
        if (!current()) return;
        if (instant) {
          const existing = getLookup(instant.reservedId);
          if (existing) {
            navigate(`/result/${encodeURIComponent(existing.id)}/chat`);
            return;
          }
          const saved = createLookup(instant.scanState, instant.reservedId);
          if (!saved.ok) {
            setError(saved.message);
            return;
          }
          if (getCloudSyncStatus().configured) {
            void syncLookupToCloud(saved.value).catch(() => {});
          }
          navigate(`/result/${encodeURIComponent(saved.value.id)}/chat`);
          return;
        }
      }

      const analysis =
        mode === "rescan"
          ? await analyzeScenePart(scan, object, current, parentId)
          : (pending.current ?? (await analyzeScenePart(scan, object, current, parentId)));
      if (!current() || !analysis) return;
      pending.current = analysis;
      const saved = createLookup(analysis.scanState, analysis.reservedId);
      if (!saved.ok) {
        setError(saved.message);
        return;
      }
      if (!analysis.lookupId && getCloudSyncStatus().configured) {
        void syncLookupToCloud(saved.value).catch(() => {});
      }
      navigate(`/result/${encodeURIComponent(saved.value.id)}/chat`);
    } catch (cause) {
      if (current()) setError(getAIErrorMessage(cause));
    } finally {
      inFlight.current = false;
      if (current()) setBusyMode(null);
    }
  }

  return (
    <section
      aria-label="Selected part details"
      className="space-y-4 rounded-[24px] border border-white/10 bg-[#0D1520] p-4 shadow-[0_14px_40px_rgba(0,0,0,0.35)]"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3.5 text-xs font-semibold text-[#D4E4F0] transition-colors hover:border-[#8AC7DE]/45 hover:bg-white/[0.1] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A8DCF0]"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          All parts
        </button>

        {typeof partIndex === "number" && totalParts ? (
          <span className="text-[11px] font-semibold text-[#8BA9C4]">
            Part {partIndex + 1} of {totalParts}
          </span>
        ) : null}

        {isIsolating || (!hasCutout && onRetryCutout) ? (
          <div className="flex items-center gap-1.5">
            {isIsolating ? <Badge variant="cyan">Refining…</Badge> : null}
            {!hasCutout && onRetryCutout ? (
              <button
                type="button"
                aria-label="Retry part cutout"
                title="Retry cutout"
                disabled={isIsolating}
                onClick={onRetryCutout}
                className="inline-flex size-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#8BA9C4] transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-45"
              >
                <RefreshCw
                  className={`size-3.5 ${isIsolating ? "animate-spin motion-reduce:animate-none" : ""}`}
                  aria-hidden
                />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-extrabold tracking-tight text-white">{object.name}</h2>
          {categoryLabel ? (
            <Badge variant="cyan" className="capitalize">
              {categoryLabel}
            </Badge>
          ) : null}
        </div>
        <p className="mt-1.5 text-xs leading-5 text-[#9BB7CE]">
          Ask DeepSpec what this part does, common failure signs, or whether a repair quote makes sense.
        </p>
      </div>

      {/* Show clean isolated cutout preview ONLY when an actual cutout is ready (no duplicate crop box). */}
      {hasCutout ? (
        <div className="grid h-36 place-items-center overflow-hidden rounded-2xl border border-[#8AC7DE]/30 bg-[radial-gradient(circle_at_50%_45%,rgba(114,190,220,0.26),rgba(8,13,22,0.96))] p-3 shadow-[0_0_24px_rgba(94,147,166,0.2)]">
          <img
            alt={`Item view for ${object.name}`}
            src={object.isolatedImageBase64}
            className="h-full w-full object-contain drop-shadow-[0_0_14px_rgba(124,204,235,0.55)]"
            onError={() => setFailedMask(object.isolatedImageBase64)}
          />
        </div>
      ) : null}

      <div className="space-y-2">
        <Button
          variant="primary"
          size="lg"
          disabled={busyMode !== null || disabled}
          onClick={() => void openPartChat("instant")}
          className="w-full"
        >
          <MessageSquare className="size-4" aria-hidden />
          {busyMode === "instant" ? "Opening chat…" : "Ask about this part"}
        </Button>

        <Button
          variant="ghost"
          size="sm"
          disabled={busyMode !== null || disabled}
          onClick={() => void openPartChat("rescan")}
          className="w-full text-[#8BA9C4] hover:text-white"
        >
          {busyMode === "rescan" ? (
            <>
              <Sparkles className="size-3.5 animate-pulse motion-reduce:animate-none" aria-hidden />
              Re-scanning this area…
            </>
          ) : (
            <>
              <ScanSearch className="size-3.5" aria-hidden />
              Deep re-scan part
            </>
          )}
        </Button>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-[#C2766B]/35 bg-[#C2766B]/12 px-3 py-2 text-xs font-medium text-[#F4CFC9]"
        >
          {error}
        </p>
      ) : null}
    </section>
  );
}
