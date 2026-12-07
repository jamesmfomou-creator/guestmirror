"use client";

import { FileDown } from "lucide-react";
import { track } from "@/lib/analytics";

/**
 * GuestMirror Pro: "Télécharger le PDF" on a report the account owns. Uses the
 * browser's own print-to-PDF (A4 layout in globals.css @media print, cover page
 * ProPdfCover): nothing is uploaded or generated on a server, so the report
 * never leaves the owner's browser. Works on desktop and on phones (iOS /
 * Android: "Enregistrer en PDF" in the print sheet).
 */
export function ProPdfExport({ analysisId }: { analysisId: string }) {
  function exportPdf() {
    track("pro_report_pdf_clicked", { analysisId });
    // Folded sections open first, so the PDF holds the whole report.
    document.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]').forEach((b) => b.click());
    document.querySelectorAll("details:not([open])").forEach((d) => d.setAttribute("open", ""));
    window.setTimeout(() => window.print(), 350);
  }
  return (
    <div className="mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-end gap-3" data-print-hide>
      <p className="text-[12.5px] text-muted-2">PDF A4 prêt à transmettre à tes propriétaires</p>
      <button
        type="button"
        onClick={exportPdf}
        className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 text-[14px] font-semibold text-foreground transition-colors hover:border-accent hover:text-accent-hover"
      >
        <FileDown aria-hidden size={16} />
        Télécharger le PDF
      </button>
    </div>
  );
}

/** Print-only cover page (same content as the Brive Connect exports). */
export function ProPdfCover({ propertyName, platformLabel, date }: { propertyName: string; platformLabel: string; date: string }) {
  return (
    <section className="pdf-cover hidden">
      <p className="text-[15px] font-bold uppercase tracking-[0.14em] text-[#b8522d]">GuestMirror · Rapport d&apos;optimisation</p>
      <h1 className="mt-6 text-[48px] font-bold leading-tight text-[#1c1a17]">{propertyName}</h1>
      <p className="mt-4 text-[20px] text-[#6a625c]">
        Annonce {platformLabel} · analyse du {date}
      </p>
      <p className="mt-14 max-w-[640px] text-[15px] leading-relaxed text-[#6a625c]">
        Ce rapport analyse la présentation de l&apos;annonce telle qu&apos;un voyageur la découvre : photos, titre, description.
        Il ne prédit ni ne garantit les réservations. Les propositions de textes et les éléments marqués « à vérifier » sont à
        confirmer avant toute publication.
      </p>
    </section>
  );
}
