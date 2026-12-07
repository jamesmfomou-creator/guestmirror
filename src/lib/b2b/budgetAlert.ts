import { SUPABASE_CONFIGURED } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { windowStart } from "@/lib/aiBudget";
import { sendBudgetAlertEmail } from "@/lib/email";

// B2B AI budget alerts (lib/aiBudget.ts, scope "b2b"): the owner gets ONE
// e-mail per window and threshold -- 80 % (time to raise the cap) and 100 %
// (analyses are suspended: items end "ai_budget_exhausted", no credit used,
// the client can relaunch). Checked by the B2B cron after each run. The B2C
// analyses never read this budget, so they are never blocked by it.
//
// Dedupe: a server row in analytics_events (analysis_server_* rows are kept
// out of every dashboard figure, lib/admin/analytics.ts). The cron runs one
// at a time; a rare double send is acceptable, a missed alert is not.

export const BUDGET_ALERT_THRESHOLDS = [0.8, 1] as const;

/** Thresholds reached by `spent` that were not alerted yet. */
export function alertsDue(spentUsd: number, capUsd: number, alreadySent: ReadonlySet<number>): number[] {
  if (!(capUsd > 0)) return [];
  // Below 100 %, the next call may not fit: "exhausted" means less than one bounded call left.
  return BUDGET_ALERT_THRESHOLDS.filter((t) => !alreadySent.has(t) && spentUsd >= capUsd * t - (t === 1 ? 0.25 : 0));
}

export async function checkBudgetAlerts(now = new Date()): Promise<number[]> {
  const cap = Number(process.env.AI_BUDGET_USD);
  const to = process.env.B2B_ALERT_EMAIL?.trim();
  if (!SUPABASE_CONFIGURED || !(cap > 0) || !to) return [];
  const scope = process.env.AI_BUDGET_SCOPE?.trim() || "b2b";
  const since = windowStart(process.env.AI_BUDGET_WINDOW, now);
  if (!since) return [];
  const db = getSupabaseAdmin()! as unknown as {
    from: (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const { data: rows, error } = await db.from("ai_budget_ledger").select("reserved_usd, actual_usd").eq("scope", scope).gte("created_at", since.toISOString());
  if (error) return [];
  const spent = (rows as { reserved_usd: number; actual_usd: number | null }[]).reduce((s, r) => s + Number(r.actual_usd ?? r.reserved_usd), 0);
  const key = `${scope}:${since.toISOString()}`;
  const { data: sentRows } = await db.from("analytics_events").select("metadata").eq("event_name", "analysis_server_budget_alert").eq("metadata->>window", key);
  const sent = new Set<number>((sentRows ?? []).map((r: { metadata: { threshold: number } }) => Number(r.metadata?.threshold)));
  const due = alertsDue(spent, cap, sent);
  for (const t of due) {
    await db.from("analytics_events").insert({ event_name: "analysis_server_budget_alert", source: "server", metadata: { window: key, threshold: t, spent_usd: Math.round(spent * 100) / 100, cap_usd: cap } });
    try {
      await sendBudgetAlertEmail({ to, threshold: t, spentUsd: spent, capUsd: cap, since });
    } catch (err) {
      console.error("[b2b] budget alert e-mail failed:", err instanceof Error ? err.message : err);
    }
    console.warn(`[b2b] AI budget ${Math.round(t * 100)} % reached: ${spent.toFixed(2)} $ of ${cap} $ (${key})`);
  }
  return due;
}
