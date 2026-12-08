import { useEffect, useId, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { createPromptedProductIsolation } from "../../lib/promptableSegmentation";
import { getAccountScope, isAccountScopeCurrent } from "../../lib/accountScope";
import type { IsolatedObject } from "../../types";

/** Keep the original aspect ratio, including when the rest of the frame is clipped away. */
export function SelectedPartPicture({ source, object }: { source: string; object: IsolatedObject }) {
  const clipId = useId();
  const [failedMask, setFailedMask] = useState<string>();
  const [photo, setPhoto] = useState<{ src: string; width: number; height: number }>();
  const [attempt, setAttempt] = useState<{
    source: string;
    object: IsolatedObject;
    phase: "working" | "unavailable" | "ready";
    mask?: string;
  }>();
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, [object, source]);

  const current = attempt?.source === source && attempt.object === object ? attempt : undefined;
  const savedMask =
    object.focusMode !== "crop" &&
    object.focusMode !== "full_frame" &&
    object.isolatedImageBase64 &&
    object.isolatedImageBase64 !== failedMask
      ? object.isolatedImageBase64
      : undefined;
  const mask = savedMask ?? (current?.mask !== failedMask ? current?.mask : undefined);

  async function isolatePart() {
    const id = ++request.current;
    const scope = getAccountScope();
    setAttempt({ source, object, phase: "working" });
    const result = await createPromptedProductIsolation({ imageBase64: source, capturedAt: "" }, object.focusBox).catch(
      () => null,
    );
    if (id !== request.current || !isAccountScopeCurrent(scope)) return;
    setAttempt(
      result?.isolatedImageBase64
        ? { source, object, phase: "ready", mask: result.isolatedImageBase64 }
        : { source, object, phase: "unavailable" },
    );
  }

  useEffect(() => {
    if (mask || !source) return;
    const image = new Image();
    image.onload = () => setPhoto({ src: source, width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => setPhoto({ src: source, width: 0, height: 0 });
    image.src = source;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [source, mask]);

  const box = object.focusBox;
  const frame = photo?.src === source && photo.width > 0 && photo.height > 0 ? photo : null;
  const x = frame ? box.x * frame.width : 0;
  const y = frame ? box.y * frame.height : 0;
  const width = frame ? Math.min(box.width, 1 - box.x) * frame.width : 0;
  const height = frame ? Math.min(box.height, 1 - box.y) * frame.height : 0;

  return (
    <figure
      className="mt-3 rounded-2xl border border-white/10 bg-[#080B10] p-2.5 text-white"
      data-testid="scan-item-view"
    >
      <figcaption className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#8BA9C4]">
        <span className="truncate">{mask ? "Isolated part" : "Selected area"} · {object.name}</span>
      </figcaption>
      <div className="grid h-40 place-items-center overflow-hidden rounded-xl bg-[radial-gradient(circle_at_50%_40%,rgba(94,147,166,0.14),rgba(5,8,13,0.92))]">
        {mask ? (
          <img
            alt={`Item view for ${object.name}`}
            src={mask}
            className="h-full w-full object-contain"
            onError={() => setFailedMask(mask)}
          />
        ) : frame && width > 0 && height > 0 ? (
          <svg
            className="h-full w-full"
            viewBox={`${x} ${y} ${width} ${height}`}
            role="img"
            aria-label={`Photo crop for ${object.name}`}
          >
            <defs>
              <clipPath id={clipId}>
                <rect x={x} y={y} width={width} height={height} />
              </clipPath>
            </defs>
            <image href={source} width={frame.width} height={frame.height} clipPath={`url(#${clipId})`} />
          </svg>
        ) : (
          <span className="text-xs text-[#6E90AE]">
            {photo?.src === source || !source ? "Photo unavailable" : "Opening photo…"}
          </span>
        )}
      </div>
      {!mask && source ? (
        <div className="mt-2.5">
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.05] px-3 text-xs font-semibold text-[#D4E4F0] transition-colors hover:bg-white/[0.1] hover:text-white disabled:opacity-45"
            disabled={current?.phase === "working"}
            onClick={() => void isolatePart()}
          >
            <Sparkles className="size-3.5 text-[#86B2C0]" aria-hidden />
            {current?.phase === "working" ? "Isolating part…" : "Isolate selected part"}
          </button>
          {current?.phase === "unavailable" ? (
            <p role="status" className="mt-1.5 text-xs text-[#8BA9C4]">
              This device could not separate the part outline. The photo crop is still available.
            </p>
          ) : null}
        </div>
      ) : null}
    </figure>
  );
}
