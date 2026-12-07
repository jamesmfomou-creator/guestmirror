import { describe, expect, it, vi } from "vitest";
import { runWorker, WORKER_LIMITS, type WorkerDeps } from "./worker";
import type { EngineDeps } from "./engine";
import type { BatchItem } from "./types";

const item = (id: string): BatchItem => ({
  id, batchId: "b1", propertyId: "p1", position: 0, status: "running", analysisId: null, errorCode: null,
  creditSource: null, attempts: 1, startedAt: null, finishedAt: null, nextAttemptAt: null,
});

/** Engine deps that skip every item quickly (property removed): enough to drive the worker loop. */
const quickDeps = (): EngineDeps =>
  ({
    plan: async () => ({ kind: "conciergerie", grantId: "g", credits: 1, monthly: 1, extra: 0, quota: 1, blockedReason: null, periodEnd: null }),
    getProperty: async () => null,
    finishItem: async () => {},
    refreshBatchStatus: async () => "completed",
    track: async () => {},
  }) as unknown as EngineDeps;

describe("runWorker", () => {
  it("drains the queue across lanes and stops when it is empty", async () => {
    let n = 0;
    const deps: WorkerDeps = {
      claimAny: vi.fn(async () => (n < 5 ? { outcome: "claimed" as const, item: item(`i${n++}`), ownerEmail: "a@x.fr" } : { outcome: "empty" as const })),
      depsFor: () => quickDeps(),
      now: () => 0,
      log: () => {},
    };
    const r = await runWorker(10 * 60_000, deps, 3);
    expect(r.processed).toBe(5);
    expect(r.statuses).toEqual({ skipped: 5 });
    expect(r.stoppedBy).toEqual({ empty: 3 });
  });

  it("never starts an item that could not finish before the deadline", async () => {
    const deps: WorkerDeps = { claimAny: vi.fn(), depsFor: () => quickDeps(), now: () => 1000, log: () => {} };
    const r = await runWorker(1000 + WORKER_LIMITS.itemBudgetMs - 1, deps, 2);
    expect(deps.claimAny).not.toHaveBeenCalled();
    expect(r.stoppedBy).toEqual({ time: 2 });
  });

  it("stops a lane on busy / capped (limits are decided by the database)", async () => {
    const deps: WorkerDeps = { claimAny: async () => ({ outcome: "capped" as const }), depsFor: () => quickDeps(), now: () => 0, log: () => {} };
    expect((await runWorker(10 * 60_000, deps, 1)).stoppedBy).toEqual({ capped: 1 });
  });

  it("an item that throws does not stop the lane (it is reclaimed later)", async () => {
    let n = 0;
    const deps: WorkerDeps = {
      claimAny: async () => (n < 2 ? { outcome: "claimed" as const, item: item(`i${n++}`), ownerEmail: "a@x.fr" } : { outcome: "empty" as const }),
      depsFor: () => ({ ...quickDeps(), getProperty: async () => { throw new Error("db"); } }) as EngineDeps,
      now: () => 0,
      log: () => {},
    };
    const r = await runWorker(10 * 60_000, deps, 1);
    expect(r.processed).toBe(0);
    expect(r.stoppedBy).toEqual({ empty: 1 });
  });
});
