import { engineDepsFor } from "./runtime";
import * as store from "./store";
import { runWorker, type WorkerReport } from "./worker";

/** The worker with its real dependencies, for a function that started at `startedAt` with `maxDurationS`. */
export function runServerWorker(startedAt: number, maxDurationS: number): Promise<WorkerReport> {
  // 15 s kept for the response and the last writes.
  const deadline = startedAt + maxDurationS * 1000 - 15_000;
  return runWorker(deadline, {
    claimAny: store.claimAnyItem,
    depsFor: engineDepsFor,
    now: () => Date.now(),
    log: (l) => console.error(l),
  });
}
