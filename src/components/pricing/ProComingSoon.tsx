import { cn } from "@/lib/utils";

/**
 * GuestMirror Pro's place for a button while the offer is not open: a plain
 * label, not a button, not a link -- nothing to click, no payment (owner's
 * decision 2026-12-07; /api/checkout also refuses the offer).
 */
export function ProComingSoon({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "inline-flex w-full items-center justify-center rounded-full border border-dashed border-border px-6 py-3.5 text-[15px] font-medium text-muted",
        className
      )}
    >
      Bientôt disponible
    </p>
  );
}
