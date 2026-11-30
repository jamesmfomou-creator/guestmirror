import { NextRequest } from "next/server";
import { requirePro, json } from "@/lib/b2b/auth";
import { createBatchSchema } from "@/lib/b2b/validation";
import { startableAnalyses } from "@/lib/b2b/quota";
import { readinessOf } from "@/lib/b2b/portfolio";
import * as store from "@/lib/b2b/store";
import { airbnbAutoFetchEnabled, trackB2B } from "@/lib/b2b/runtime";

// Creates a grouped analysis. Only properties that can be analysed now are
// queued; the others are returned as "not queued" with the reason, so the
// owner never pays for, nor waits on, a property that would be skipped.
export async function POST(req: NextRequest) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { email, plan } = auth.ctx;
  const parsed = createBatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Sélection invalide." }, 400);
  const ids = [...new Set(parsed.data.propertyIds)];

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
    return json(
      {
        error: plan.kind === "conciergerie" ? "Tu n'as plus d'analyses disponibles pour le moment." : "Tu as atteint la limite quotidienne d'analyses groupées.",
        code: plan.kind === "conciergerie" ? "no_credit" : "daily_cap_reached",
      },
      409
    );
  }
  // Never queue more than the credits can pay for: the rest stays unselected.
  const queued = ready.slice(0, startable);
  for (const id of ready.slice(startable)) notQueued.push({ propertyId: id, reason: plan.kind === "conciergerie" ? "no_credit" : "daily_cap_reached" });

  const batch = await store.createBatch(email, queued);
  await trackB2B("b2b_batch_created", email, { batch_id: batch.id, queued: queued.length, not_queued: notQueued.length, plan: plan.kind });
  return json({ batch, notQueued }, 201);
}

export async function GET() {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  return json({ batches: await store.listBatches(auth.ctx.email, 10) });
}
