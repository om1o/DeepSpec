import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { motion } from "motion/react";
import { TransformComponent, TransformWrapper, type ReactZoomPanPinchContentRef } from "react-zoom-pan-pinch";
import { Crop, Image as ImageIcon, RotateCcw, Scan, SlidersHorizontal, Sparkles } from "lucide-react";
import type { IsolatedObject, VisualFocusBox, VisualFocusMode } from "../../types";
import type { DerivedIssue, SceneChip } from "../../lib/resultFacts";
import { cn } from "../../lib/cn";
import ScanThumb from "../ui/ScanThumb";
import {
  edgeSafeShift,
  getContainedStageStyle,
  getFocusLabelPlacement,
  orderSceneObjects,
} from "./isolatedPartViewGeometry";
import { FocusAreaEditor } from "./FocusAreaEditor";

type PhotoView = "original" | "outline" | "cutout";
type CorrectFocus = (box: VisualFocusBox, objectIndex: number | null) => void;

type IsolatedPartViewProps = {
  frameBase64: string;
  isolatedImageBase64?: string;
  focusBox?: VisualFocusBox;
  focusMode: VisualFocusMode;
  label: string;
  issue?: DerivedIssue | null;
  sceneChips?: SceneChip[];
  objects?: IsolatedObject[];
  variant: "scanner" | "result";
  initialView?: PhotoView;
  isVisible?: boolean;
  /** Subtle background progressive isolation indicator (non-blocking). */
  isIsolating?: boolean;
  /** Controlled multi-object focus (lifted to the parent so a detail card can react). */
  focusedObjectIndex?: number | null;
  onFocusObject?: (index: number | null) => void;
  /** Normalized original-photo geometry. Multi-object indices use orderSceneObjects order.
   * The parent saves this correction and invalidates the old cutout; it is not a new mask. */
  onCorrectFocus?: CorrectFocus;
};

// A starting point for an explicitly opened editor, never inferred photo evidence.
const DRAFT_BOX: VisualFocusBox = { confidence: 0, height: 0.4, width: 0.68, x: 0.16, y: 0.28 };

/**
 * Google Lens-style interactive photo stage.
 * - Full-bleed aspect-locked frame with smooth pinch / wheel / double-tap zoom.
 * - Tier A ("mask" + cutout): real transparent cutout lifted with subtle Motion physics.
 * - Tier B ("crop"): crisp spotlight window & restrained electric-cyan frame.
 * - Multi-object overview: clean glowing numbered Lens dots (never colliding text stacks).
 * - Compact floating corner pill keeps Original / Areas / Cutout / Adjust accessible without clutter.
 */
export function IsolatedPartView(props: IsolatedPartViewProps) {
  // A different original photo is a different coordinate space. Discard unsaved view/edit
  // state rather than allowing an earlier selection to reappear when browsing photos.
  return <IsolatedPartViewContent key={props.frameBase64} {...props} />;
}

function IsolatedPartViewContent({
  frameBase64,
  isolatedImageBase64,
  focusBox,
  focusMode,
  label,
  issue,
  sceneChips,
  objects,
  variant,
  isVisible = true,
  isIsolating = false,
  focusedObjectIndex,
  onFocusObject,
  onCorrectFocus,
  initialView,
}: IsolatedPartViewProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [failedCutoutSource, setFailedCutoutSource] = useState<string | null>(null);
  const [viewState, setViewState] = useState<{ frame: string; view: PhotoView } | null>(null);
  const [editTarget, setEditTarget] = useState<{ frame: string; box: VisualFocusBox; apply: CorrectFocus } | null>(null);
  const hasBox = Boolean(focusBox);
  const view = viewState?.frame === frameBase64 ? viewState.view : initialView ?? (hasBox ? "cutout" : "original");
  const editing = editTarget?.frame === frameBase64;
  const setView = (next: PhotoView) => setViewState({ frame: frameBase64, view: next });

  useEffect(() => {
    if (!isVisible || !frameBase64) {
      return;
    }
    const isLens = Boolean(objects?.length);
    const cutout = Boolean(focusBox) && focusMode === "mask" && Boolean(isolatedImageBase64) && failedCutoutSource !== isolatedImageBase64;
    const cropWindow = !cutout && Boolean(focusBox) && (focusMode === "crop" || focusMode === "mask");
    const tier = isLens ? "Lens (multi-object)" : cutout ? "A · Isolated cutout" : cropWindow ? "B · Focused crop" : "C · In view";
    console.info("[DeepSpec TRACE] IsolatedPartView", {
      variant,
      focusModeReceived: focusMode,
      isolatedImageBase64: isolatedImageBase64 ? `yes (~${Math.round((isolatedImageBase64.length * 0.75) / 1024)}KB)` : "no",
      cutoutErrored: Boolean(isolatedImageBase64) && failedCutoutSource === isolatedImageBase64,
      tier,
    });
  }, [variant, isVisible, frameBase64, focusMode, isolatedImageBase64, focusBox, failedCutoutSource, objects]);

  if (!isVisible || !frameBase64) {
    return null;
  }

  if (objects?.length) {
    return (
      <LensOverview
        frameBase64={frameBase64}
        objects={objects}
        issue={issue}
        variant={variant}
        isIsolating={isIsolating}
        focusedIndex={focusedObjectIndex}
        onFocusChange={onFocusObject}
        onCorrectFocus={onCorrectFocus}
        initialView={initialView}
      />
    );
  }

  const box = focusBox;
  const showCutout =
    view === "cutout" &&
    !editing &&
    hasBox &&
    focusMode === "mask" &&
    Boolean(isolatedImageBase64) &&
    failedCutoutSource !== isolatedImageBase64;
  const showCropWindow =
    view === "cutout" && !editing && !showCutout && hasBox && (focusMode === "crop" || focusMode === "mask");
  const chips = sceneChips ?? [];
  const busyScene = chips.length > 0;
  const blurBackground = showCutout || showCropWindow;
  const backgroundEffect = !blurBackground
    ? ""
    : busyScene
      ? "brightness-[0.82] saturate-[0.92]"
      : "scale-105 blur-[14px] brightness-[0.55]";
  const anchor = issue?.anchor ?? null;

  const testId = variant === "scanner" ? "focused-part-overlay" : "result-focus-frame";
  const frameAlt = variant === "scanner" ? "Reviewed scan photo" : "Captured car part";

  return (
    <ArStage
      frameBase64={frameBase64}
      ariaLabel={hasBox ? "Photo selection" : "Original photo"}
      containerClassName="pointer-events-auto absolute inset-0"
      dataFocusMode={hasBox ? focusMode : "full_frame"}
      testId={testId}
      editing={editing}
      isIsolating={isIsolating}
      controls={
        !editing ? (
          <PhotoStagePill
            view={view}
            onView={setView}
            editing={editing}
            canCorrect={Boolean(onCorrectFocus)}
            onCorrect={() => {
              if (!onCorrectFocus) return;
              setView("outline");
              setEditTarget({ frame: frameBase64, box: { ...(focusBox ?? DRAFT_BOX) }, apply: onCorrectFocus });
            }}
          />
        ) : null
      }
    >
      <ScanThumb
        alt={frameAlt}
        className={cn("absolute inset-0 h-full w-full object-cover transition-[filter] duration-300 motion-reduce:transition-none", backgroundEffect)}
        src={frameBase64}
      />
      {blurBackground ? (
        <div aria-hidden className={cn("absolute inset-0", busyScene ? "bg-[#050911]/20" : "bg-[#050911]/45")} />
      ) : null}

      {/* Tier A: real transparent cutout lifted cleanly over softly dimmed frame */}
      {showCutout && box ? (
        <motion.img
          alt={`Isolated ${label}`}
          className="absolute object-contain drop-shadow-[0_0_2px_rgba(238,248,255,0.9)] drop-shadow-[0_0_12px_rgba(114,190,220,0.78)]"
          data-testid="isolated-part-image"
          src={isolatedImageBase64}
          style={percentBox(box)}
          initial={reducedMotion ? false : { scale: 0.985 }}
          animate={reducedMotion ? undefined : { scale: 1.02 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          onError={() => setFailedCutoutSource(isolatedImageBase64 ?? null)}
        />
      ) : null}

      {/* Tier B: crisp spotlight window aligned with the original pixels */}
      {showCropWindow && box ? (
        <img
          aria-hidden
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          data-testid="focused-part-crop"
          src={frameBase64}
          style={{ clipPath: clipFor(box) }}
        />
      ) : null}

      {/* Subtle electric-cyan focus frame + crisp single label tag */}
      {view !== "original" && !editing && box ? (
        <div
          className="pointer-events-none absolute rounded-[18px] ring-1 ring-[#A8DCF0]/85 shadow-[0_0_24px_rgba(94,147,166,0.32)]"
          data-testid="focused-part-window"
          style={percentBox(box)}
        >
          <CornerMarks />
          <div
            className="absolute flex w-max items-center gap-2 rounded-full border border-white/15 bg-[#080B10]/88 px-3 py-1.5 text-white shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-md"
            data-testid="focused-part-label"
            style={getFocusLabelPlacement(box)}
          >
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[#86B2C0]" />
            <span className="sr-only">{showCutout ? "Isolated" : "Focused"}</span>
            <span className="truncate text-xs font-bold tracking-tight">{label}</span>
          </div>
        </div>
      ) : null}

      {view !== "original" && !editing
        ? chips.map((chip, index) => <SceneChipLabel key={`${chip.object.name}-${index}`} chip={chip} />)
        : null}

      {view !== "original" && !editing && issue && anchor ? (
        <ApproximateIssueArea anchor={anchor} text={issue.text} />
      ) : null}

      {editing && editTarget ? (
        <FocusAreaEditor
          key={frameBase64}
          box={editTarget.box}
          onCancel={() => setEditTarget(null)}
          onApply={(corrected) => {
            editTarget.apply(corrected, null);
            setEditTarget(null);
            setView("outline");
          }}
        />
      ) : null}
    </ArStage>
  );
}

/**
 * Full-bleed aspect-locked AR stage wrapped in smooth pinch/wheel/double-tap zoom.
 * Zoom automatically disables and resets to 1x during area correction editing.
 */
function ArStage({
  frameBase64,
  ariaLabel,
  containerClassName,
  dataFocusMode,
  dataLens,
  testId,
  children,
  controls,
  editing = false,
  isIsolating = false,
}: {
  frameBase64: string;
  ariaLabel: string;
  containerClassName: string;
  dataFocusMode: string;
  dataLens?: string;
  testId: string;
  children: ReactNode;
  controls?: ReactNode;
  editing?: boolean;
  isIsolating?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef<ReactZoomPanPinchContentRef | null>(null);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number } | null>(null);
  const [frameAspect, setFrameAspect] = useState<number | null>(null);
  const [scale, setScale] = useState(1);

  const effectiveScale = editing ? 1 : scale;

  useEffect(() => {
    if (editing && transformRef.current) {
      transformRef.current.resetTransform(0);
    }
  }, [editing]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      return;
    }
    const measure = () => setContainerSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!frameBase64 || typeof Image === "undefined") {
      return;
    }
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        setFrameAspect(image.naturalWidth / image.naturalHeight);
      }
    };
    image.src = frameBase64;
    return () => {
      image.onload = null;
    };
  }, [frameBase64]);

  const stageStyle = getContainedStageStyle(containerSize, frameAspect);

  return (
    <div
      aria-label={ariaLabel}
      className={cn("relative flex flex-col overflow-hidden bg-[#05080D]", containerClassName)}
      data-focus-mode={dataFocusMode}
      data-lens={dataLens}
      data-testid={testId}
    >
      <div
        ref={containerRef}
        className="relative h-full min-h-0 flex-1 overflow-hidden"
        data-testid="ar-photo-region"
      >
        {/* Subtle blurred edge fill behind letterboxed aspect-ratio frames */}
        <img
          aria-hidden
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover blur-[26px] brightness-[0.38]"
          src={frameBase64}
        />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[#05080D]/45" />

        <TransformWrapper
          ref={transformRef}
          initialScale={1}
          minScale={1}
          maxScale={4}
          centerOnInit
          limitToBounds
          disabled={editing}
          panning={{ disabled: editing || effectiveScale <= 1.02 }}
          pinch={{ disabled: editing }}
          wheel={{ disabled: editing, step: 0.2 }}
          doubleClick={{ disabled: editing, mode: "toggle", step: 2 }}
          onTransform={(_ref, state) => {
            setScale(state.scale);
          }}
        >
          <TransformComponent
            wrapperStyle={{ width: "100%", height: "100%", position: "relative" }}
            contentStyle={{
              width: "100%",
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
            wrapperProps={{
              "aria-label": "Interactive inspection photo",
            }}
          >
            <div className="overflow-hidden" data-testid="ar-stage" style={stageStyle}>
              {children}
            </div>
          </TransformComponent>
        </TransformWrapper>

        {/* Floating Reset zoom pill — visible ONLY when zoomed past 1.05x */}
        {effectiveScale > 1.05 && !editing ? (
          <button
            type="button"
            aria-label="Reset zoom"
            onClick={() => {
              transformRef.current?.resetTransform(200);
              setScale(1);
            }}
            className="pointer-events-auto absolute bottom-3 left-3 z-[60] inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/15 bg-[#080B10]/82 px-3 text-xs font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.5)] backdrop-blur-md transition-colors hover:border-white/30 hover:bg-[#0D1520] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0]"
          >
            <RotateCcw className="size-3.5 text-[#86B2C0]" aria-hidden />
            Reset zoom
          </button>
        ) : null}

        {/* Quiet non-blocking indicator while background cutouts upgrade */}
        {isIsolating && effectiveScale <= 1.05 && !editing ? (
          <div
            aria-live="polite"
            className="pointer-events-none absolute bottom-3 left-3 z-[55] inline-flex items-center gap-2 rounded-full border border-[#86B2C0]/25 bg-[#080B10]/72 px-2.5 py-1 text-[11px] font-medium text-[#AAC9D3] backdrop-blur-md"
          >
            <span className="size-1.5 animate-pulse rounded-full bg-[#86B2C0] motion-reduce:animate-none" aria-hidden />
            Refining cutouts
          </div>
        ) : null}

        {/* Compact floating view & adjust pill in the bottom-right corner */}
        {controls}
      </div>
    </div>
  );
}

/**
 * Multi-object Google Lens view:
 * - Overview: sleek glowing numbered dots positioned at each part's center (never overlapping text walls).
 * - Focused: gently dims the frame, lifts transparent cutout with Motion (or clean spotlight window),
 *   and displays ONE crisp tag for the active part only.
 */
function LensOverview({
  frameBase64,
  objects,
  issue,
  variant,
  isIsolating = false,
  focusedIndex: controlledFocus,
  onFocusChange,
  onCorrectFocus,
  initialView = "cutout",
}: {
  frameBase64: string;
  objects: IsolatedObject[];
  issue?: DerivedIssue | null;
  variant: "scanner" | "result";
  isIsolating?: boolean;
  focusedIndex?: number | null;
  onFocusChange?: (index: number | null) => void;
  onCorrectFocus?: CorrectFocus;
  initialView?: PhotoView;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const controlled = typeof onFocusChange === "function";
  const [localFocus, setLocalFocus] = useState<{ frame: string; index: number | null } | null>(null);
  const [viewState, setViewState] = useState<{ frame: string; view: PhotoView } | null>(null);
  const [editTarget, setEditTarget] = useState<{
    frame: string;
    index: number;
    box: VisualFocusBox;
    apply: CorrectFocus;
  } | null>(null);
  const [failedCutouts, setFailedCutouts] = useState<string[]>([]);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const view = viewState?.frame === frameBase64 ? viewState.view : initialView;
  const setView = (next: PhotoView) => setViewState({ frame: frameBase64, view: next });
  const focusedIndex = controlled
    ? (controlledFocus ?? null)
    : localFocus?.frame === frameBase64
      ? localFocus.index
      : null;
  const setFocused = (index: number | null) => {
    if (controlled) {
      onFocusChange?.(index);
    } else {
      setLocalFocus({ frame: frameBase64, index });
    }
  };

  const ordered = useMemo(() => orderSceneObjects(objects), [objects]);
  const markerPositions = useMemo(() => computeNonOverlappingDots(ordered), [ordered]);
  const anchor = issue?.anchor ?? null;
  const focusedObject = focusedIndex !== null ? ordered[focusedIndex] : undefined;
  const editing = editTarget?.frame === frameBase64 && editTarget.index === focusedIndex;

  const hasCutout = (object: IsolatedObject) =>
    object.focusMode !== "crop" &&
    object.focusMode !== "full_frame" &&
    Boolean(object.isolatedImageBase64) &&
    !failedCutouts.includes(object.isolatedImageBase64);

  const cutoutCount = ordered.filter(hasCutout).length;
  const cropCount = ordered.length - cutoutCount;
  const testId = variant === "scanner" ? "focused-part-overlay" : "result-focus-frame";
  const frameAlt = variant === "scanner" ? "Reviewed scan photo" : "Captured car part";

  const dimBackground =
    view === "cutout" && !editing && (focusedIndex !== null || cutoutCount > 0);
  const backgroundClass =
    !dimBackground
      ? ""
      : focusedIndex !== null
        ? "brightness-[0.46] saturate-[0.9]"
        : "brightness-[0.68] saturate-[0.95]";

  return (
    <ArStage
      frameBase64={frameBase64}
      ariaLabel="Photo selections"
      containerClassName="pointer-events-auto absolute inset-0"
      dataFocusMode={cropCount ? (cutoutCount ? "mixed" : "crop") : "mask"}
      dataLens="multi"
      testId={testId}
      editing={editing}
      isIsolating={isIsolating}
      controls={
        !editing ? (
          <PhotoStagePill
            view={view}
            onView={setView}
            editing={editing}
            canCorrect={Boolean(onCorrectFocus)}
            needsSelection={!focusedObject}
            onCorrect={() => {
              if (focusedIndex === null || !focusedObject || !onCorrectFocus) return;
              setView("outline");
              setEditTarget({
                frame: frameBase64,
                index: focusedIndex,
                box: { ...focusedObject.focusBox },
                apply: onCorrectFocus,
              });
            }}
          />
        ) : null
      }
    >
      {/* Background captured photo */}
      <ScanThumb
        alt={frameAlt}
        className={cn(
          "absolute inset-0 h-full w-full object-cover transition-[filter] duration-300 motion-reduce:transition-none",
          backgroundClass,
        )}
        src={frameBase64}
      />
      {dimBackground ? (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 transition-opacity duration-300",
            focusedIndex !== null ? "bg-[#05080D]/35" : "bg-[#05080D]/20",
          )}
        />
      ) : null}

      {/* Tapping empty space returns to all-parts overview */}
      {view !== "original" && !editing ? (
        <button
          type="button"
          aria-label="Show all objects"
          className="absolute inset-0 h-full w-full cursor-default"
          onClick={() => setFocused(null)}
        />
      ) : null}

      {/* Clean spotlight crop window for focused crop-only object (no duplicate background-image glitches) */}
      {view === "cutout" && !editing && focusedObject && !hasCutout(focusedObject) ? (
        <img
          aria-hidden
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          data-testid="lens-focused-crop"
          src={frameBase64}
          style={{ clipPath: clipFor(focusedObject.focusBox), zIndex: 26 }}
        />
      ) : null}

      {/* Interactive regions + real transparent cutouts (lifted smoothly with Motion) */}
      {view !== "original" && !editing
        ? ordered.map((object, index) => {
            const isFocused = focusedIndex === index;
            const isOverview = focusedIndex === null;
            const objectHasCutout = hasCutout(object);
            const cutoutOpacity = isFocused || isOverview ? 1 : 0.16;
            const pulse = object.primary && objectHasCutout && (isFocused || isOverview);
            const showOutline = view === "outline";
            return (
              <button
                key={`${object.name}-${index}`}
                type="button"
                aria-label={`Select ${object.name}`}
                data-testid="lens-object"
                aria-pressed={isFocused}
                onMouseEnter={() => setHoveredIndex(index)}
                onMouseLeave={() => setHoveredIndex((prev) => (prev === index ? null : prev))}
                className={cn(
                  "absolute rounded-2xl transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0] motion-reduce:transition-none",
                  pulse && "lens-pulse-primary",
                  showOutline &&
                    (isFocused
                      ? "border-2 border-[#86B2C0] bg-[#5E93A6]/10"
                      : "border border-white/55 hover:border-[#86B2C0]"),
                  !showOutline && !objectHasCutout && isOverview && "hover:ring-1 hover:ring-[#86B2C0]/55",
                )}
                style={{
                  ...percentBox(object.focusBox),
                  zIndex: isFocused ? 30 : 20,
                  filter:
                    view === "cutout" && objectHasCutout && !pulse
                      ? object.primary
                        ? "drop-shadow(0 0 2px rgba(238,248,255,0.9)) drop-shadow(0 0 12px rgba(114,190,220,0.78))"
                        : "drop-shadow(0 0 2px rgba(235,245,255,0.65)) drop-shadow(0 0 7px rgba(134,178,192,0.55))"
                      : undefined,
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  setFocused(isFocused ? null : index);
                }}
              >
                {view === "cutout" && objectHasCutout ? (
                  <motion.img
                    alt={`Isolated ${object.name}`}
                    className="h-full w-full object-contain"
                    src={object.isolatedImageBase64}
                    style={{ opacity: cutoutOpacity }}
                    initial={reducedMotion ? false : { scale: 0.985 }}
                    animate={
                      reducedMotion
                        ? { opacity: cutoutOpacity }
                        : { opacity: cutoutOpacity, scale: isFocused ? 1.03 : 1 }
                    }
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    onError={() =>
                      setFailedCutouts((previous) => [...previous, object.isolatedImageBase64])
                    }
                  />
                ) : null}
              </button>
            );
          })
        : null}

      {/* Sleek glowing numbered Lens dots (never colliding text pill stacks) */}
      {view !== "original" && !editing
        ? ordered.map((object, index) => {
            const pos = markerPositions[index];
            const isFocused = focusedIndex === index;
            const isOverview = focusedIndex === null;
            const isHovered = hoveredIndex === index && isOverview;
            if (isFocused) return null;
            return (
              <div
                key={`dot-${object.name}-${index}`}
                className="pointer-events-none absolute z-40"
                style={{
                  left: `${pos.x * 100}%`,
                  top: `${pos.y * 100}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                <button
                  type="button"
                  aria-label={`Focus ${object.name}`}
                  data-testid="lens-dot"
                  onMouseEnter={() => setHoveredIndex(index)}
                  onMouseLeave={() => setHoveredIndex((prev) => (prev === index ? null : prev))}
                  onClick={(event) => {
                    event.stopPropagation();
                    setFocused(index);
                  }}
                  className={cn(
                    "pointer-events-auto relative flex size-7 items-center justify-center rounded-full border text-[11px] font-bold transition-transform duration-150 hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0] motion-reduce:transition-none motion-reduce:hover:scale-100",
                    isOverview
                      ? object.primary
                        ? "ds-lens-dot-pulse border-[#C9EAFF] bg-[#0B1826]/92 text-white"
                        : "border-[#A8DCF0]/75 bg-[#080B10]/85 text-[#EEF5FB] shadow-[0_0_12px_rgba(114,190,220,0.42),0_4px_14px_rgba(0,0,0,0.55)]"
                      : "size-6 border-white/40 bg-[#080B10]/65 text-white/75 opacity-60 hover:opacity-100",
                  )}
                >
                  {index + 1}
                </button>
                {isHovered ? (
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute left-1/2 top-full mt-1.5 w-max max-w-[180px] -translate-x-1/2 truncate rounded-full border border-white/15 bg-[#080B10]/92 px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg backdrop-blur-md"
                  >
                    {object.name}
                  </div>
                ) : null}
              </div>
            );
          })
        : null}

      {/* Active focused part spotlight frame + ONE crisp non-overlapping tag */}
      {view !== "original" && !editing && focusedObject ? (
        <motion.div
          className="pointer-events-none absolute rounded-[18px] ring-1 ring-[#A8DCF0]/85 shadow-[0_0_24px_rgba(94,147,166,0.32)]"
          data-testid="lens-focused-frame"
          initial={reducedMotion ? false : { opacity: 0.7, scale: 0.985 }}
          animate={reducedMotion ? undefined : { opacity: 1, scale: 1 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          style={{ ...percentBox(focusedObject.focusBox), zIndex: 35 }}
        >
          <CornerMarks />
          <div
            className="absolute flex w-max items-center gap-2 rounded-full border border-[#8AC7DE]/45 bg-[#080B10]/92 px-3 py-1.5 text-white shadow-[0_0_20px_rgba(114,190,220,0.32),0_12px_32px_rgba(0,0,0,0.6)] backdrop-blur-md"
            data-testid="lens-focused-label"
            style={getFocusLabelPlacement(focusedObject.focusBox)}
          >
            <span
              aria-hidden="true"
              className={cn(
                "inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold shadow-[0_0_10px_rgba(168,220,240,0.75)]",
                view === "cutout" && hasCutout(focusedObject)
                  ? "bg-[#A8DCF0] text-[#08131E]"
                  : "bg-[#86B2C0] text-[#08131E]",
              )}
            >
              {(focusedIndex ?? 0) + 1}
            </span>
            <span className="sr-only">{view === "cutout" && hasCutout(focusedObject) ? "Isolated" : "Focused"}</span>
            <span className="truncate text-xs font-bold tracking-tight">{focusedObject.name}</span>
          </div>
        </motion.div>
      ) : null}

      {view !== "original" && !editing && issue && anchor ? (
        <ApproximateIssueArea anchor={anchor} text={issue.text} />
      ) : null}

      {editing && editTarget ? (
        <FocusAreaEditor
          key={`${frameBase64}-${editTarget.index}`}
          box={editTarget.box}
          onCancel={() => setEditTarget(null)}
          onApply={(corrected) => {
            editTarget.apply(corrected, editTarget.index);
            setEditTarget(null);
            setView("outline");
          }}
        />
      ) : null}
    </ArStage>
  );
}

/**
 * Compact floating corner button that opens a quiet popover for switching photo view modes
 * (Original / Areas / Cutout) and entering area adjustment without crowding the main canvas.
 */
function PhotoStagePill({
  view,
  onView,
  editing,
  canCorrect,
  needsSelection,
  onCorrect,
}: {
  view: PhotoView;
  onView: (view: PhotoView) => void;
  editing: boolean;
  canCorrect: boolean;
  needsSelection?: boolean;
  onCorrect: () => void;
}) {
  const [open, setOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || editing) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, editing]);

  const modes = [
    { id: "original" as const, label: "Original", title: "Original photo", icon: ImageIcon },
    { id: "outline" as const, label: "Areas", title: "Show part areas", icon: Scan },
    { id: "cutout" as const, label: "Cutout", title: "Highlight & cutouts", icon: Sparkles },
  ];

  return (
    <div ref={menuContainerRef} className="pointer-events-auto absolute bottom-3 right-3 z-[60]">
      {open && !editing ? (
        <div
          className="absolute bottom-11 right-0 w-44 rounded-2xl border border-white/14 bg-[#080B10]/94 p-1.5 text-white shadow-[0_16px_40px_rgba(0,0,0,0.7)] backdrop-blur-xl"
        >
          <div role="group" aria-label="Photo view" className="flex flex-col gap-0.5">
            {modes.map(({ id, label, title, icon: Icon }) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  title={title}
                  aria-pressed={active}
                  disabled={editing}
                  onClick={() => {
                    onView(id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0] disabled:opacity-45",
                    active
                      ? "bg-[#F5F8FC] text-[#08131E] shadow-sm"
                      : "text-[#B2CCDF] hover:bg-white/10 hover:text-white",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {canCorrect ? (
            <>
              <div aria-hidden className="my-1.5 h-px bg-white/10" />
              <button
                type="button"
                aria-label="Correct area"
                title={needsSelection ? "Select a part first to adjust its area" : "Adjust selected area"}
                disabled={editing || needsSelection}
                onClick={() => {
                  setOpen(false);
                  onCorrect();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#B2CCDF] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0] disabled:opacity-35"
              >
                <Crop className="size-3.5 shrink-0" aria-hidden />
                <span>Correct area</span>
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      <button
        type="button"
        aria-label="Photo view options"
        aria-expanded={open}
        aria-haspopup="true"
        title="View options"
        disabled={editing}
        onClick={() => setOpen((previous) => !previous)}
        className={cn(
          "inline-flex size-10 items-center justify-center rounded-full border border-white/18 bg-[#080B10]/85 text-[#C7D8E6] shadow-[0_10px_28px_rgba(0,0,0,0.55)] backdrop-blur-md transition-all hover:border-[#8AC7DE]/60 hover:bg-[#0D1520] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A8DCF0] disabled:opacity-45",
          (open || view !== "cutout") && "border-[#8AC7DE]/65 text-white shadow-[0_0_16px_rgba(114,190,220,0.35),0_10px_28px_rgba(0,0,0,0.55)]",
        )}
      >
        <SlidersHorizontal className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/**
 * Computes non-overlapping normalized (0..1) centers for numbered Lens dots.
 * If two objects have nearly identical centers, nudges them gently apart.
 */
function computeNonOverlappingDots(objects: IsolatedObject[]): Array<{ x: number; y: number }> {
  const placed: Array<{ x: number; y: number }> = [];
  const minDist = 0.085;

  for (const object of objects) {
    let x = clampRange(object.focusBox.x + object.focusBox.width / 2, 0.07, 0.93);
    let y = clampRange(object.focusBox.y + object.focusBox.height / 2, 0.09, 0.91);

    for (let step = 0; step < 8; step++) {
      const collision = placed.find((point) => Math.hypot(point.x - x, point.y - y) < minDist);
      if (!collision) break;
      const angle = (step * Math.PI) / 3 + placed.length * 0.7;
      x = clampRange(x + Math.cos(angle) * minDist, 0.07, 0.93);
      y = clampRange(y + Math.sin(angle) * minDist, 0.09, 0.91);
    }

    placed.push({ x, y });
  }

  return placed;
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

function SceneChipLabel({ chip }: { chip: SceneChip }) {
  const cx = clamp01(chip.box.x + chip.box.width / 2);
  const cy = clamp01(chip.box.y + chip.box.height / 2);
  return (
    <div
      className="pointer-events-none absolute w-max max-w-[44%]"
      data-testid="scene-chip"
      style={{
        left: `${cx * 100}%`,
        top: `${cy * 100}%`,
        transform: `translate(${edgeSafeShift(cx)},${edgeSafeShift(cy)})`,
      }}
    >
      <span className="block truncate rounded-full border border-white/20 bg-[#080B10]/80 px-2.5 py-1 text-[11px] font-semibold text-white shadow-[0_8px_22px_rgba(2,6,23,0.45)] backdrop-blur-md">
        {chip.object.name}
      </span>
    </div>
  );
}

function ApproximateIssueArea({ anchor, text }: { anchor: VisualFocusBox; text: string }) {
  return (
    <>
      <div
        className="pointer-events-none absolute z-40 rounded-lg border-2 border-dashed border-amber-300/85"
        style={percentBox(anchor)}
        data-testid="approximate-issue-area"
        aria-label="Approximate evidence area"
      />
      <div className="pointer-events-none absolute inset-x-3 bottom-14 z-40 w-fit max-w-[calc(100%_-_24px)] rounded-2xl border border-amber-300/30 bg-[#080B10]/92 px-3 py-2 text-xs leading-snug text-white shadow-lg backdrop-blur-md">
        <p className="font-semibold text-amber-200">Approximate area — not an exact damage boundary</p>
        <p data-testid="issue-callout" className="mt-0.5 text-[#D4E4F0]">{text}</p>
      </div>
    </>
  );
}

function CornerMarks() {
  const common = "absolute size-5 border-[#C9EAFF] drop-shadow-[0_0_8px_rgba(124,204,235,0.75)]";
  return (
    <>
      <span aria-hidden className={`${common} -left-0.5 -top-0.5 rounded-tl-[16px] border-l-[3px] border-t-[3px]`} />
      <span aria-hidden className={`${common} -right-0.5 -top-0.5 rounded-tr-[16px] border-r-[3px] border-t-[3px]`} />
      <span aria-hidden className={`${common} -bottom-0.5 -left-0.5 rounded-bl-[16px] border-b-[3px] border-l-[3px]`} />
      <span aria-hidden className={`${common} -bottom-0.5 -right-0.5 rounded-br-[16px] border-b-[3px] border-r-[3px]`} />
    </>
  );
}

function percentBox(box: VisualFocusBox): CSSProperties {
  return {
    left: `${clamp01(box.x) * 100}%`,
    top: `${clamp01(box.y) * 100}%`,
    width: `${clamp01(box.width) * 100}%`,
    height: `${clamp01(box.height) * 100}%`,
  };
}

function clipFor(box: VisualFocusBox) {
  const top = clamp01(box.y) * 100;
  const left = clamp01(box.x) * 100;
  const right = clamp01(1 - box.x - box.width) * 100;
  const bottom = clamp01(1 - box.y - box.height) * 100;
  return `inset(${top}% ${right}% ${bottom}% ${left}% round 16px)`;
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function clampRange(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
