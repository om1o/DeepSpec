import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Drawer as VaulDrawer } from "vaul";
import { X } from "lucide-react";
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type HTMLAttributes } from "react";
import { cn } from "../../../lib/cn";

export function Sheet(props: ComponentPropsWithoutRef<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root {...props} />;
}
export function SheetTrigger(props: ComponentPropsWithoutRef<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger {...props} />;
}
export function SheetClose(props: ComponentPropsWithoutRef<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close {...props} />;
}
export function SheetPortal(props: ComponentPropsWithoutRef<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal {...props} />;
}

export const SheetOverlay = forwardRef<
  ElementRef<typeof DialogPrimitive.Overlay>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-[#04070C]/75 backdrop-blur-sm transition-opacity duration-200",
      className,
    )}
    {...props}
  />
));
SheetOverlay.displayName = DialogPrimitive.Overlay.displayName;

export type SheetContentProps = ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  side?: "bottom" | "right";
};

export const SheetContent = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ className, children, side = "right", ...props }, ref) => (
  <SheetPortal>
    <SheetOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed z-50 flex flex-col border-white/12 bg-[#080B10] text-[#EEF5FB] shadow-[0_24px_80px_rgba(0,0,0,0.75)] focus:outline-none",
        side === "bottom"
          ? "inset-x-0 bottom-0 max-h-[86dvh] rounded-t-[26px] border-t pb-[max(20px,env(safe-area-inset-bottom))]"
          : "inset-x-0 bottom-0 max-h-[88dvh] rounded-t-[26px] border-t pb-[max(20px,env(safe-area-inset-bottom))] lg:inset-y-0 lg:left-auto lg:right-0 lg:max-h-none lg:w-full lg:max-w-[520px] lg:rounded-l-[24px] lg:rounded-tr-none lg:border-l lg:border-t-0 lg:pb-6",
        className,
      )}
      {...props}
    >
      <div
        aria-hidden
        className="mx-auto mt-3 mb-1 h-1 w-10 shrink-0 rounded-full bg-white/20 lg:hidden"
      />
      {children}
      <DialogPrimitive.Close
        aria-label="Close"
        className="absolute right-4 top-4 inline-flex size-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-[#B2CCDF] transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86B2C0]"
      >
        <X className="size-4" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = DialogPrimitive.Content.displayName;

export function SheetHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex shrink-0 flex-col gap-1 border-b border-white/10 px-5 pb-4 pt-3 pr-14", className)}
      {...props}
    />
  );
}

export const SheetTitle = forwardRef<
  ElementRef<typeof DialogPrimitive.Title>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-base font-bold tracking-tight text-white", className)}
    {...props}
  />
));
SheetTitle.displayName = DialogPrimitive.Title.displayName;

export const SheetDescription = forwardRef<
  ElementRef<typeof DialogPrimitive.Description>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-xs leading-5 text-[#8BA9C4]", className)}
    {...props}
  />
));
SheetDescription.displayName = DialogPrimitive.Description.displayName;

/* Vaul-powered tactile bottom drawer primitive for swipeable Lens sheets */
export function LensDrawer(props: ComponentPropsWithoutRef<typeof VaulDrawer.Root>) {
  return <VaulDrawer.Root {...props} />;
}
export function LensDrawerTrigger(props: ComponentPropsWithoutRef<typeof VaulDrawer.Trigger>) {
  return <VaulDrawer.Trigger {...props} />;
}
export function LensDrawerClose(props: ComponentPropsWithoutRef<typeof VaulDrawer.Close>) {
  return <VaulDrawer.Close {...props} />;
}
export function LensDrawerPortal(props: ComponentPropsWithoutRef<typeof VaulDrawer.Portal>) {
  return <VaulDrawer.Portal {...props} />;
}
export function LensDrawerTitle(props: ComponentPropsWithoutRef<typeof VaulDrawer.Title>) {
  return <VaulDrawer.Title {...props} />;
}
export function LensDrawerDescription(props: ComponentPropsWithoutRef<typeof VaulDrawer.Description>) {
  return <VaulDrawer.Description {...props} />;
}

export const LensDrawerOverlay = forwardRef<
  ElementRef<typeof VaulDrawer.Overlay>,
  ComponentPropsWithoutRef<typeof VaulDrawer.Overlay>
>(({ className, ...props }, ref) => (
  <VaulDrawer.Overlay
    ref={ref}
    className={cn("fixed inset-0 z-50 bg-[#04070C]/75 backdrop-blur-sm", className)}
    {...props}
  />
));
LensDrawerOverlay.displayName = "LensDrawerOverlay";

export const LensDrawerContent = forwardRef<
  ElementRef<typeof VaulDrawer.Content>,
  ComponentPropsWithoutRef<typeof VaulDrawer.Content>
>(({ className, children, ...props }, ref) => (
  <LensDrawerPortal>
    <LensDrawerOverlay />
    <VaulDrawer.Content
      ref={ref}
      className={cn(
        "fixed inset-x-0 bottom-0 z-50 mt-24 flex max-h-[88dvh] flex-col rounded-t-[26px] border-t border-white/12 bg-[#080B10] text-[#EEF5FB] shadow-[0_-18px_60px_rgba(0,0,0,0.75)] focus:outline-none",
        className,
      )}
      {...props}
    >
      <div aria-hidden className="mx-auto mt-3 mb-2 h-1.5 w-11 shrink-0 rounded-full bg-white/20" />
      {children}
    </VaulDrawer.Content>
  </LensDrawerPortal>
));
LensDrawerContent.displayName = "LensDrawerContent";
