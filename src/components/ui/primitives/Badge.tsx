import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../../lib/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide",
  {
    variants: {
      variant: {
        default: "border-white/12 bg-white/[0.06] text-[#D4E4F0]",
        cyan: "border-[#5E93A6]/40 bg-[#5E93A6]/15 text-[#AAC9D3]",
        muted: "border-white/8 bg-[#0D1520] text-[#8BA9C4]",
        success: "border-[#6FA98B]/40 bg-[#6FA98B]/14 text-[#A7D3BC]",
        warning: "border-[#C99A5B]/45 bg-[#C99A5B]/14 text-[#E6C28F]",
        danger: "border-[#C2766B]/45 bg-[#C2766B]/14 text-[#EAB6AE]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> &
  VariantProps<typeof badgeVariants>;

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
