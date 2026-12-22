import type { IsolatedObject } from "../../../types";
import { cn } from "../../../lib/cn";

type PartChipStripProps = {
  objects: IsolatedObject[];
  focusedIndex: number | null;
  frameBase64?: string;
  disabled?: boolean;
  onSelect: (index: number | null) => void;
  className?: string;
};

export function PartChipStrip({
  objects,
  focusedIndex,
  frameBase64,
  disabled = false,
  onSelect,
  className,
}: PartChipStripProps) {
  if (!objects.length) return null;

  return (
    <section
      aria-label="Parts in this photo"
      className={cn("w-full min-w-0", className)}
    >
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto px-4 py-2.5 lg:px-0 lg:py-0">
        <button
          type="button"
          disabled={disabled}
          aria-pressed={focusedIndex === null}
          onClick={() => onSelect(null)}
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A8DCF0] disabled:opacity-45",
            focusedIndex === null
              ? "border-[#A8DCF0]/80 bg-[linear-gradient(180deg,#F8FCFF_0%,#E6F2FA_100%)] text-[#08131E] shadow-[0_0_20px_rgba(124,204,235,0.34)]"
              : "border-white/14 bg-[#0D1520]/90 text-[#B2CCDF] hover:border-[#8AC7DE]/45 hover:text-white",
          )}
        >
          All
        </button>

        {objects.map((object, index) => {
          const active = focusedIndex === index;
          const hasCutout =
            object.focusMode !== "crop" &&
            object.focusMode !== "full_frame" &&
            Boolean(object.isolatedImageBase64);
          const showThumb = hasCutout || Boolean(frameBase64);
          const cx = Math.round((object.focusBox.x + object.focusBox.width / 2) * 100);
          const cy = Math.round((object.focusBox.y + object.focusBox.height / 2) * 100);

          return (
            <button
              key={`${object.name}-${index}`}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelect(active ? null : index)}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-2xl border px-2.5 py-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A8DCF0] disabled:opacity-45",
                active
                  ? "border-[#9AD4EA]/85 bg-[linear-gradient(180deg,rgba(114,190,220,0.26),rgba(78,110,146,0.18))] text-white shadow-[0_0_22px_rgba(114,190,220,0.34),inset_0_1px_0_rgba(255,255,255,0.22)]"
                  : "border-white/12 bg-[#0D1520]/90 text-[#D4E4F0] hover:border-[#8AC7DE]/45 hover:text-white",
              )}
            >
              {showThumb ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative block size-8 shrink-0 overflow-hidden rounded-lg border",
                    hasCutout
                      ? "border-[#8AC7DE]/45 bg-[radial-gradient(circle_at_50%_45%,rgba(114,190,220,0.28),rgba(8,13,22,0.96))]"
                      : "border-white/12 bg-[#080E16]",
                  )}
                >
                  {hasCutout ? (
                    <img
                      src={object.isolatedImageBase64}
                      alt=""
                      aria-hidden="true"
                      className="h-full w-full object-contain p-0.5 drop-shadow-[0_0_6px_rgba(138,206,232,0.7)]"
                    />
                  ) : (
                    <img
                      src={frameBase64}
                      alt=""
                      aria-hidden="true"
                      className="h-full w-full object-cover"
                      style={{ objectPosition: `${cx}% ${cy}%`, transform: "scale(1.45)" }}
                    />
                  )}
                </span>
              ) : null}
              <span
                aria-hidden="true"
                className={cn(
                  "inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                  active
                    ? "bg-[#A8DCF0] text-[#08131E] shadow-[0_0_10px_rgba(168,220,240,0.75)]"
                    : "bg-white/10 text-[#AAC9D3]",
                )}
              >
                {index + 1}
              </span>
              <span className="max-w-[160px] truncate pr-1">{object.name}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
