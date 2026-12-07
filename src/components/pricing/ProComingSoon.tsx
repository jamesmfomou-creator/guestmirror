"use client";

import Link from "next/link";
import { track } from "@/lib/analytics";
import { proSalesOpen } from "@/lib/proOffer";
import { cn } from "@/lib/utils";

/**
 * GuestMirror Pro's action on every pricing surface (landing, /pricing,
 * result-page paywall). Sales closed (lib/proOffer.ts): a plain label, nothing
 * to click, no payment. Open: "Choisir GuestMirror Pro" to /pro (account, then
 * the 34,90 €/mois checkout).
 */
export function ProComingSoon({ className, source = "pricing" }: { className?: string; source?: string }) {
  if (proSalesOpen()) {
    return (
      <Link
        href="/pro"
        onClick={() => track("pro_cta_clicked", { source })}
        className={cn(
          "inline-flex w-full items-center justify-center rounded-full border border-border bg-background px-6 py-3.5 text-[15px] font-semibold text-foreground transition-colors hover:border-accent hover:text-accent-hover",
          className
        )}
      >
        Choisir GuestMirror Pro
      </Link>
    );
  }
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
