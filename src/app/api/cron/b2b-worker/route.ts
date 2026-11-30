import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { SUPABASE_CONFIGURED } from "@/lib/env";
import { runServerWorker } from "@/lib/b2b/workerRuntime";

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
  const report = await runServerWorker(startedAt, maxDuration);
  if (report.processed > 0) console.log(`[b2b-worker] processed=${report.processed} statuses=${JSON.stringify(report.statuses)} stopped=${JSON.stringify(report.stoppedBy)} ms=${Date.now() - startedAt}`);
  return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
}
