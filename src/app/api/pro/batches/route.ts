import { NextRequest, after } from "next/server";
import { requirePro, json } from "@/lib/b2b/auth";
import { createBatchSchema } from "@/lib/b2b/validation";
import { startableAnalyses } from "@/lib/b2b/quota";
import { planView, readinessOf } from "@/lib/b2b/portfolio";
import * as store from "@/lib/b2b/store";
import { airbnbAutoFetchEnabled, trackB2B } from "@/lib/b2b/runtime";
import { runServerWorker } from "@/lib/b2b/workerRuntime";

// The worker starts right after the response (after(), kept alive by
// Vercel up to maxDuration); the cron (every minute) takes over for the
// rest and after any interruption. Nothing depends on the browser.
export const maxDuration = 800;

/** Grouped analyses one account may create per hour (abuse ceiling; credits already cap the spend). */
const MAX_BATCHES_PER_HOUR = 10;

// Creates a grouped analysis. Only properties that can be analysed now are
// queued; the others are returned as "not queued" with the reason, so the
// owner never pays for, nor waits on, a property that would be skipped.
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { email, plan } = auth.ctx;
  const parsed = createBatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Sélection invalide." }, 400);
  const ids = [...new Set(parsed.data.propertyIds)];
  if ((await store.countRecentBatches(email, 3_600_000)) >= MAX_BATCHES_PER_HOUR) {
    return json({ error: "Tu as lancé beaucoup d'analyses groupées en peu de temps. Réessaie dans un moment.", code: "rate_limited" }, 429);
  }

  const owned = await store.listProperties(email);
  const byId = new Map(owned.map((p) => [p.id, p]));
  const autoFetch = airbnbAutoFetchEnabled();
  const ready: string[] = [];
  const notQueued: { propertyId: string; reason: string }[] = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (!p) notQueued.push({ propertyId: id, reason: "not_found" });
    else if (readinessOf(p, autoFetch) !== "ready") notQueued.push({ propertyId: id, reason: readinessOf(p, autoFetch) });
    else ready.push(id);
  }
  if (ready.length === 0) return json({ error: "Aucun logement de la sélection ne peut être analysé pour le moment.", notQueued, code: "nothing_ready" }, 409);

  const counts = await store.activityCounts(email);
  const startable = startableAnalyses(plan, counts);
  if (startable <= 0) {
    return json({ error: "Tu n'as plus d'analyses disponibles pour le moment.", code: "no_credit", notQueued }, 409);
  }
  // Never queue more than the credits can pay for: the rest stays unselected.
  const wanted = ready.slice(0, startable);
  for (const id of ready.slice(startable)) notQueued.push({ propertyId: id, reason: "no_credit" });

  const batch = await store.createBatch(email, wanted);
  const queuedIds = new Set(batch?.items.map((i) => i.propertyId) ?? []);
  // Left out by the database: already queued or running in another batch
  // (another tab, or a batch still in progress).
  for (const id of wanted) if (!queuedIds.has(id)) notQueued.push({ propertyId: id, reason: "already_running" });
  if (!batch) {
    return json({ error: "Ces logements sont déjà en cours d'analyse.", code: "already_running", notQueued }, 409);
  }
  await trackB2B("b2b_batch_created", email, { batch_id: batch.id, queued: batch.items.length, not_queued: notQueued.length, plan: plan.kind });
  after(async () => {
    try {
      const report = await runServerWorker(startedAt, maxDuration);
      // One line per kick-off: lets the pre-production check read how long after() really ran.
      console.log(`[b2b-kickoff] batch=${batch.id} processed=${report.processed} statuses=${JSON.stringify(report.statuses)} stopped=${JSON.stringify(report.stoppedBy)} ms=${Date.now() - startedAt}`);
    } catch (err) {
      console.error("[pro] kick-off worker failed (the cron takes over):", err instanceof Error ? err.message : err);
    }
  });
  // Credits as they are now (queued items included), so the page never shows a stale count.
  const planNow = planView(plan, await store.activityCounts(email));
  return json({ batch, notQueued, plan: planNow }, 201);
}

export async function GET() {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  return json({ batches: await store.listBatches(auth.ctx.email, 10) });
}
