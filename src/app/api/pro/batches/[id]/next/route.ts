import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePro, json } from "@/lib/b2b/auth";
import { B2B_LIMITS } from "@/lib/b2b/quota";
import { processNextItem } from "@/lib/b2b/engine";
import { engineDepsFor } from "@/lib/b2b/runtime";
import * as store from "@/lib/b2b/store";

// Runs ONE item of a grouped analysis and returns. The dashboard calls it in
// a loop (at most B2B_LIMITS.maxConcurrency at a time) while the tab is open;
// a later version can call it from a queue or a cron instead. Same ceiling as
// api/analyze: one analysis fits in it.
export const maxDuration = 280;

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return json({ error: "Analyse groupée introuvable." }, 404);
  const batch = await store.getBatch(id, auth.ctx.email);
  if (!batch) return json({ error: "Analyse groupée introuvable." }, 404);

  const counts = await store.activityCounts(auth.ctx.email);
  if (counts.running >= B2B_LIMITS.maxConcurrency) return json({ busy: true, retryAfterMs: 5000 }, 429);

  try {
    const step = await processNextItem(id, engineDepsFor(auth.ctx.email));
    return json({ step, batch: await store.getBatch(id, auth.ctx.email) });
  } catch (err) {
    console.error(`[pro] batch step failed batch=${id}:`, err instanceof Error ? err.message : err);
    return json({ error: "Une erreur est survenue. Réessaie dans un instant." }, 500);
  }
}
