// Conciergerie (B2B) reports are private: only the account that owns the
// report -- a browser whose session proved the report's email
// (lib/access/session.ts) -- may read it or act on it. Enforced server side
// wherever a report is loaded from an id the client sends (the report page,
// which also signs its photo URLs, and every route taking an analysis id).
// For anyone else a private report does not exist (404, its existence is
// not revealed). No external sharing.
//
// B2C reports are untouched: still readable by their link, exactly as
// before (getAnalysisForViewer returns them as getAnalysis does).

import { getAnalysis } from "@/lib/store";
import { currentIdentity } from "@/lib/access/session";
import { normalizeEmail } from "@/lib/access/accessStore";
import type { AnalysisRecord } from "@/lib/types";

/** A report made from a portfolio property (lib/b2b). Every B2C report: false. */
export function isProReport(a: Pick<AnalysisRecord, "property_id" | "batch_item_id">): boolean {
  return Boolean(a.property_id || a.batch_item_id);
}

/** Whether `viewerEmail` (the session's proven email, or null) may see this report. */
export function reportVisibleTo(a: Pick<AnalysisRecord, "property_id" | "batch_item_id" | "email">, viewerEmail: string | null | undefined): boolean {
  if (!isProReport(a)) return true;
  const owner = normalizeEmail(a.email);
  const viewer = normalizeEmail(viewerEmail ?? null);
  return Boolean(owner && viewer && owner === viewer);
}

/** getAnalysis, except that a private report of another account is null (= not found). */
export async function getAnalysisForViewer(id: string): Promise<AnalysisRecord | null> {
  const analysis = await getAnalysis(id);
  if (!analysis || !isProReport(analysis)) return analysis;
  const identity = await currentIdentity();
  return reportVisibleTo(analysis, identity?.email) ? analysis : null;
}
