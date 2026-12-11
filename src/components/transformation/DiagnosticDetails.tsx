"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { track } from "@/lib/analytics";

/**
 * The classic diagnostic (score, weaknesses, priorities, photos...) under the
 * transformation, folded: it explains the changes, it is no longer the
 * result. Server-rendered children, opened on request.
 */
export function DiagnosticDetails({
  analysisId,
  score,
  defaultOpen = false,
  children,
}: {
  analysisId: string;
  score: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="mx-auto mt-8 max-w-5xl sm:mt-12" aria-labelledby="tx-diag">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) track("transformation_diagnostic_opened", { analysisId });
        }}
        aria-expanded={open}
        className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 rounded-[22px] border border-border bg-card px-5 py-5 text-left hover:border-foreground/25 sm:px-6"
      >
        <span>
          <span id="tx-diag" className="block font-display text-[20px] font-semibold tracking-tight text-foreground">
            Pourquoi ces changements : le diagnostic
          </span>
          <span className="mt-1 block text-[14px] text-muted">
            Établi sur ton annonce actuelle ({score}/100), critère par critère. Les numéros de photos suivent leur ordre actuel.
          </span>
        </span>
        <ChevronDown size={20} className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div hidden={!open}>{children}</div>
    </section>
  );
}
