import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { SUPABASE_CONFIGURED } from "@/lib/env";
import { runServerWorker } from "@/lib/b2b/workerRuntime";
import { b2bMode } from "@/lib/b2b/access";
import { checkBudgetAlerts } from "@/lib/b2b/budgetAlert";
import { isSweepMinute, supabaseSweepDeps, sweepUnreferencedPhotos } from "@/lib/storageSweep";

// Background worker of grouped analyses, called by Vercel Cron every minute
// (vercel.json; production deployments only). Vercel sends
// "Authorization: Bearer <CRON_SECRET>". Without CRON_SECRET the route refuses
// everything (fail closed). It takes no input: what to process comes from
// the database queue only.
export const maxDuration = 800;
export const dynamic = "force-dynamic";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!SUPABASE_CONFIGURED) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  // Once an hour, B2C and Pro alike: stored photos nothing references any
  // more (lib/storageSweep.ts). Never blocks the worker.
  if (isSweepMinute(new Date())) {
    const deps = supabaseSweepDeps();
    if (deps) {
      await sweepUnreferencedPhotos(deps)
        .then((r) => { if (r.removed > 0 || r.skipped > 0 || r.unavailable) console.log(`[storage-sweep] removed=${r.removed} bytes=${r.bytes} skipped=${r.skipped}${r.unavailable ? " unavailable=migration_0022" : ""}`); })
        .catch((err) => console.error("[storage-sweep] failed:", err instanceof Error ? err.message : err));
    }
  }
  // B2B switched off: the queue is not even read (lib/b2b/access.ts).
  if (b2bMode() === "off") return NextResponse.json({ processed: 0, mode: "off" }, { headers: { "Cache-Control": "no-store" } });
  const report = await runServerWorker(startedAt, maxDuration);
  // Owner alerts at 80 % / 100 % of the B2B AI budget (never blocks the run).
  await checkBudgetAlerts().catch((err) => console.error("[b2b-worker] budget alert check failed:", err instanceof Error ? err.message : err));
  if (report.processed > 0 || process.env.B2B_WORKER_VERBOSE === "1") console.log(`[b2b-worker] processed=${report.processed} statuses=${JSON.stringify(report.statuses)} stopped=${JSON.stringify(report.stoppedBy)} ms=${Date.now() - startedAt}`);
  return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
}
