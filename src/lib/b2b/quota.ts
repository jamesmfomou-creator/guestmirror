import type { ReportAccess } from "@/lib/access/reportAccess";

// Who may use the professional dashboard, and how many analyses a grouped
// run may queue right now. Pure: callers pass the resolved rights and the
// current counts.
//
// Owner's decision (30/11/2026): the dashboard, grouped analyses, portfolio
// and future PMS connectors belong to the Conciergerie offer only. Lifetime
// and legacy Plus keep every individual feature they bought (B2C report
// page, Mon espace), unchanged; they simply do not get this dashboard.
//
// Conciergerie uses its own credits, the same ones the B2C report page uses
// (monthly quota, then unused pack analyses). The database enforces the
// spending (reserve_b2b_credit, migration 0017); the counts here only decide
// what to queue and what to display.

export const B2B_LIMITS = {
  /** Properties in one grouped analysis. */
  maxBatchSize: 20,
  /** Analyses running at the same time for one account (enforced by claim_b2b_item). */
  maxConcurrency: 2,
  /** Properties per account (v1). */
  maxProperties: 200,
} as const;

export type ProPlan = {
  kind: "conciergerie";
  grantId: string;
  /** Monthly credits left + unused pack analyses. */
  credits: number;
  monthly: number;
  extra: number;
  quota: number;
  blockedReason: "payment_failed" | "period_ended" | "quota_exhausted" | null;
  periodEnd: string | null;
};

/** The professional plan of a verified visitor, or null (no dashboard). */
export function proPlanFor(access: ReportAccess): ProPlan | null {
  if (!access.verified || !access.conciergerie) return null;
  const c = access.conciergerie;
  return {
    kind: "conciergerie",
    grantId: c.grantId,
    credits: c.remaining + c.extraRemaining,
    monthly: c.remaining,
    extra: c.extraRemaining,
    quota: c.quota,
    blockedReason: c.blockedReason,
    periodEnd: c.periodEnd,
  };
}

/**
 * Analyses that may still be queued now: credits minus the items already
 * queued or running in this account's grouped analyses (each will need one).
 */
export function startableAnalyses(plan: ProPlan, counts: { pending: number }): number {
  return Math.max(0, plan.credits - Math.max(0, counts.pending));
}
