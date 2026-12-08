import type { IsolatedObject } from "../../../types";
import { cn } from "../../../lib/cn";

type PartChipStripProps = {
  objects: IsolatedObject[];
  focusedIndex: number | null;
  disabled?: boolean;
  onSelect: (index: number | null) => void;
  className?: string;
};

export function PartChipStrip({
  objects,
  focusedIndex,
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
            "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0] disabled:opacity-45",
            focusedIndex === null
              ? "border-[#86B2C0]/65 bg-[#F5F8FC] text-[#08131E] shadow-sm"
              : "border-white/12 bg-[#0D1520]/90 text-[#B2CCDF] hover:border-white/25 hover:text-white",
          )}
        >
          All
        </button>

        {objects.map((object, index) => {
          const active = focusedIndex === index;
          return (
            <button
              key={`${object.name}-${index}`}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelect(active ? null : index)}
              className={cn(
                "inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0] disabled:opacity-45",
                active
                  ? "border-[#86B2C0]/75 bg-[#5E93A6]/24 text-white shadow-[0_0_16px_rgba(94,147,166,0.28)]"
                  : "border-white/12 bg-[#0D1520]/90 text-[#D4E4F0] hover:border-white/25 hover:text-white",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                  active
                    ? "bg-[#86B2C0] text-[#08131E]"
                    : "bg-white/10 text-[#AAC9D3]",
                )}
              >
                {index + 1}
              </span>
              <span className="max-w-[180px] truncate">{object.name}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
