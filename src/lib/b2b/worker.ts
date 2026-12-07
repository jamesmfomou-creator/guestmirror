import type { EngineDeps } from "./engine";
import { MAX_ATTEMPTS, processClaimedItem } from "./engine";
import type { AnyClaimResult } from "./store";

// Server worker of grouped analyses. Runs inside a Vercel Function: the cron
// route (every minute) and, right after a batch is created, the batches route
// through after(). It keeps claiming items of ANY account until the queue is
// empty, a limit is reached, or its time is nearly up; overlapping runs are
// safe because every claim and credit reservation is atomic in the database
// (migrations 0017/0018).

export const WORKER_LIMITS = {
  /** Items one function processes at the same time. */
  lanes: 3,
  /** Items running at once per account (fairness, AI load). */
  maxPerAccount: 2,
  /** Items running at once on the whole platform (shared AI budget with B2C). */
  maxGlobal: 6,
  /** Worst case of one item (two model calls of 110 s, images, storage). */
  itemBudgetMs: 280_000,
} as const;

/** Items started per day on the whole platform (B2B_DAILY_ANALYSIS_CAP, default 200): a hard cost ceiling. */
export function dailyCap(): number {
  const n = Number(process.env.B2B_DAILY_ANALYSIS_CAP);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 200;
}

export interface WorkerDeps {
  claimAny(limits: { maxPerAccount: number; maxGlobal: number; dailyCap: number; maxAttempts: number }): Promise<AnyClaimResult>;
  depsFor(ownerEmail: string): EngineDeps;
  now(): number;
  log(line: string): void;
}

export interface WorkerReport {
  processed: number;
  statuses: Record<string, number>;
  stoppedBy: Record<string, number>;
}

/**
 * Processes items until `deadline` (epoch ms) leaves no room for one more
 * full item. Never throws for one item: a failure is recorded on that item
 * (or left "running", reclaimed later) and the lane moves on.
 */
export async function runWorker(deadline: number, deps: WorkerDeps, lanes: number = WORKER_LIMITS.lanes): Promise<WorkerReport> {
  const report: WorkerReport = { processed: 0, statuses: {}, stoppedBy: {} };
  const limits = { maxPerAccount: WORKER_LIMITS.maxPerAccount, maxGlobal: WORKER_LIMITS.maxGlobal, dailyCap: dailyCap(), maxAttempts: MAX_ATTEMPTS };
  const lane = async (n: number) => {
    // Stagger so overlapping lanes do not all hit the claim lock at once.
    if (n > 0) await new Promise((r) => setTimeout(r, n * 300));
    for (;;) {
      if (deps.now() + WORKER_LIMITS.itemBudgetMs > deadline) return void (report.stoppedBy.time = (report.stoppedBy.time ?? 0) + 1);
      let claim: AnyClaimResult;
      try {
        claim = await deps.claimAny(limits);
      } catch (err) {
        deps.log(`[b2b-worker] claim failed: ${err instanceof Error ? err.message : err}`);
        return void (report.stoppedBy.error = (report.stoppedBy.error ?? 0) + 1);
      }
      if (claim.outcome !== "claimed") return void (report.stoppedBy[claim.outcome] = (report.stoppedBy[claim.outcome] ?? 0) + 1);
      try {
        const step = await processClaimedItem(claim.item, deps.depsFor(claim.ownerEmail));
        report.processed++;
        report.statuses[step.status] = (report.statuses[step.status] ?? 0) + 1;
      } catch (err) {
        // Left "running": reclaimed after the stale delay, at most MAX_ATTEMPTS times.
        deps.log(`[b2b-worker] item ${claim.item.id} failed: ${err instanceof Error ? err.message : err}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, lanes) }, (_, n) => lane(n)));
  return report;
}
