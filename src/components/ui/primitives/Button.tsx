import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../../lib/cn";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-[background-color,border-color,color,box-shadow,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0]/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#080B10] disabled:pointer-events-none disabled:opacity-45 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100",
  {
    variants: {
      variant: {
        primary:
          "border border-white/75 bg-[linear-gradient(180deg,#FCFEFF_0%,#E8F1F7_58%,#DCE7F0_100%)] text-[#08131E] shadow-[inset_0_1px_0_#fff,0_6px_20px_rgba(0,0,0,0.28)] hover:brightness-[1.03]",
        accent:
          "border border-[#86B2C0]/45 bg-[#5E93A6]/20 text-[#EEF5FB] hover:bg-[#5E93A6]/30 hover:border-[#86B2C0]/65",
        secondary:
          "border border-white/12 bg-[#111B27] text-[#EEF5FB] hover:border-white/22 hover:bg-[#172536]",
        ghost:
          "border border-transparent bg-transparent text-[#B2CCDF] hover:bg-white/[0.07] hover:text-white",
        glass:
          "border border-white/14 bg-[#080B10]/72 text-white backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.45)] hover:border-white/28 hover:bg-[#0B121D]/85",
        danger:
          "border border-[#C2766B]/40 bg-[#C2766B]/15 text-[#F4CFC9] hover:bg-[#C2766B]/25",
      },
      size: {
        sm: "min-h-9 px-3.5 text-xs",
        md: "min-h-11 px-4 text-sm",
        lg: "min-h-12 px-5 text-sm",
        icon: "size-9 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export type LensButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants>;

export const Button = forwardRef<HTMLButtonElement, LensButtonProps>(
  ({ className, variant, size, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);

Button.displayName = "Button";
