import type { ReportAccess } from "@/lib/access/reportAccess";

// Who may use the professional dashboard, and how many analyses a grouped
// run may start right now. Pure: callers pass the resolved rights and the
// current counts.
//
// - Conciergerie (verified email, current or past subscription): its own
//   credits, the same ones the B2C report page uses (monthly quota, then
//   unused pack analyses). A run never starts an analysis it cannot pay for.
// - Unlimited rights (lifetime, legacy Plus): no credit, but a daily cap on
//   grouped analyses, so one account cannot drain the shared AI budget.
//   Whether lifetime should keep the dashboard is the owner's call
//   (B2B_UNLIMITED_ALLOWED).

export const B2B_LIMITS = {
  /** Properties in one grouped analysis. */
  maxBatchSize: 20,
  /** Analyses running at the same time for one account. */
  maxConcurrency: 2,
  /** Grouped analyses per day for unlimited rights. */
  unlimitedDailyCap: 30,
  /** Properties per account (v1). */
  maxProperties: 200,
} as const;

/** Owner's decision pending: lifetime / legacy Plus get the dashboard with the daily cap. */
export const B2B_UNLIMITED_ALLOWED = true;

export type ProPlan =
  | {
      kind: "conciergerie";
      grantId: string;
      /** Monthly credits left + unused pack analyses. */
      credits: number;
      monthly: number;
      extra: number;
      quota: number;
      blockedReason: "payment_failed" | "period_ended" | "quota_exhausted" | null;
      periodEnd: string | null;
    }
  | { kind: "unlimited"; source: "lifetime" | "legacy_lifetime" | "legacy_plus" };

/** The professional plan of a verified visitor, or null (no dashboard). */
export function proPlanFor(access: ReportAccess): ProPlan | null {
  if (!access.verified) return null;
  if (access.conciergerie) {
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
  if (access.unlimited && B2B_UNLIMITED_ALLOWED) return { kind: "unlimited", source: access.unlimited };
  return null;
}

/**
 * Analyses that may still START now: credits (or the daily cap) minus the
 * ones already running for this account, which will consume theirs.
 */
export function startableAnalyses(plan: ProPlan, counts: { running: number; startedToday: number }): number {
  const pending = Math.max(0, counts.running);
  if (plan.kind === "conciergerie") return Math.max(0, plan.credits - pending);
  return Math.max(0, B2B_LIMITS.unlimitedDailyCap - Math.max(0, counts.startedToday));
}

/** May a new worker start right now (credits and concurrency)? */
export function canStartAnother(plan: ProPlan, counts: { running: number; startedToday: number }): boolean {
  return counts.running < B2B_LIMITS.maxConcurrency && startableAnalyses(plan, counts) > 0;
}
