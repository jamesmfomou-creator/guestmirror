import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePro, json } from "@/lib/b2b/auth";
import * as store from "@/lib/b2b/store";
import { batchEmailSender, trackB2B } from "@/lib/b2b/runtime";
import { notifyBatchFinished } from "@/lib/b2b/notify";

/** Cancels the properties not started yet (running ones finish normally). */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return json({ error: "Analyse groupée introuvable." }, 404);
  // Another account's batch is "not found", like every /api/pro route.
  if (!(await store.getBatch(id, auth.ctx.email))) return json({ error: "Analyse groupée introuvable." }, 404);
  const canceled = await store.cancelQueued(id, auth.ctx.email);
  // Nothing left to run: the summary email goes out now if some analyses were done.
  await notifyBatchFinished(id, batchEmailSender).catch(() => {});
  await trackB2B("b2b_batch_canceled", auth.ctx.email, { batch_id: id, canceled });
  return json({ canceled, batch: await store.getBatch(id, auth.ctx.email) });
}
