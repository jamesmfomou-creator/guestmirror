import { batchEmailSender, engineDepsFor } from "./runtime";
import { notifyDueBatches } from "./notify";
import * as store from "./store";
import { runWorker, type WorkerReport } from "./worker";

/** The worker with its real dependencies, for a function that started at `startedAt` with `maxDurationS`. */
export async function runServerWorker(startedAt: number, maxDurationS: number): Promise<WorkerReport> {
  // 15 s kept for the response and the last writes.
  const deadline = startedAt + maxDurationS * 1000 - 15_000;
  const report = await runWorker(deadline, {
    claimAny: store.claimAnyItem,
    depsFor: engineDepsFor,
    now: () => Date.now(),
    log: (l) => console.error(l),
  });
  // Emails still due (a send that failed, a crash right after the last item).
  await notifyDueBatches(batchEmailSender).catch((err) => console.error("[b2b] email sweep failed:", err instanceof Error ? err.message : err));
  return report;
}
