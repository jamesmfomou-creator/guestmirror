import { EMAIL_CONFIGURED, SITE_URL, SUPABASE_CONFIGURED } from "@/lib/env";
import { BRAND_NAME } from "@/lib/brand";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { BatchItemStatus } from "./types";

// "Tes analyses sont terminées": ONE email per grouped analysis, when no item
// is left queued or running. Exactly-once, in three layers:
//  1. claim: batch_runs.notify_claimed_at is set by a single conditional
//     update (only one worker wins; a claim older than 10 minutes, from a
//     sender that crashed, can be taken again);
//  2. Resend idempotency key "b2b-batch-finished/<batch id>": a repeat within
//     24 h is not delivered twice;
//  3. notified_at is written after the send; the cron sweeps finished
//     batches without it (a failed send is retried, never duplicated).
// The link opens Mon espace > Mes logements, which requires the usual
// emailed-code login: the email carries no token that grants access.

export interface BatchSummary {
  total: number;
  completed: number;
  locked: number;
  notCompleted: number;
  canceled: number;
  items: { name: string; status: BatchItemStatus }[];
}

export function summarize(items: { status: BatchItemStatus; name: string }[]): BatchSummary {
  const by = (s: BatchItemStatus[]) => items.filter((i) => s.includes(i.status)).length;
  return {
    total: items.length - by(["canceled"]),
    completed: by(["completed"]),
    locked: by(["locked"]),
    notCompleted: by(["failed", "skipped"]),
    canceled: by(["canceled"]),
    items,
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

const LINE: Partial<Record<BatchItemStatus, { label: string; color: string }>> = {
  completed: { label: "Rapport prêt", color: "#2f7d4f" },
  locked: { label: "Rapport à débloquer", color: "#b7791f" },
  failed: { label: "Non analysé", color: "#b3412e" },
  skipped: { label: "Non analysé", color: "#6f6a62" },
};

export function batchFinishedEmail(s: BatchSummary): { subject: string; html: string } {
  const url = `${SITE_URL}/espace/logements`;
  const subject = s.notCompleted
    ? `Tes analyses sont terminées : ${plural(s.completed + s.locked, "rapport prêt", "rapports prêts")} sur ${s.total}`
    : s.total > 1
      ? `Tes ${s.total} analyses sont terminées`
      : "Ton analyse est terminée";
  const rows = s.items
    .filter((i) => i.status !== "canceled")
    .slice(0, 20)
    .map((i) => {
      const l = LINE[i.status] ?? { label: "", color: "#6f6a62" };
      return `<tr><td style="padding: 8px 0; border-bottom: 1px solid #ece7df; font-size: 14px;">${esc(i.name)}</td><td style="padding: 8px 0; border-bottom: 1px solid #ece7df; font-size: 13px; text-align: right; color: ${l.color}; font-weight: 600;">${l.label}</td></tr>`;
    })
    .join("");
  const failed = s.notCompleted
    ? `<p style="font-size: 14px; color: #6f6a62;">${plural(s.notCompleted, "logement n'a pas pu être analysé", "logements n'ont pas pu être analysés")} : aucune analyse n'a été décomptée pour ${s.notCompleted > 1 ? "eux" : "lui"}. La raison est indiquée dans ton espace.</p>`
    : "";
  const html = `
      <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; color: #1c1a17;">
        <h1 style="font-size: 20px;">${esc(subject)}</h1>
        <p>${plural(s.total, "logement analysé", "logements analysés")} : <strong>${plural(s.completed + s.locked, "réussite", "réussites")}</strong>${s.notCompleted ? `, ${plural(s.notCompleted, "échec", "échecs")}` : ""}.</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">${rows}</table>
        ${failed}
        <p style="margin: 24px 0;">
          <a href="${url}" style="background: #d9673f; color: #fff; padding: 12px 24px; border-radius: 999px; text-decoration: none; font-weight: 600; display: inline-block;">
            Consulter mes rapports
          </a>
        </p>
        <p style="font-size: 13px; color: #6f6a62;">Le lien ouvre ton espace ${BRAND_NAME} (${esc(url.replace(/^https?:\/\//, ""))}). Par sécurité, tu te connectes avec le code à 6 chiffres reçu par e-mail : ce message ne donne accès à rien sans lui.</p>
        <p style="font-size: 13px; color: #6f6a62;">— L'équipe ${BRAND_NAME}</p>
      </div>
    `;
  return { subject, html };
}

export interface NotifyDeps {
  send(p: { to: string; subject: string; html: string; idempotencyKey: string }): Promise<void>;
}

const RECLAIM_AFTER_MS = 10 * 60_000;

/** Sends the email of a finished batch if nobody did (or is doing) it. Returns what happened. */
export async function notifyBatchFinished(batchId: string, deps: NotifyDeps): Promise<"sent" | "nothing_to_say" | "not_finished" | "already"> {
  if (!SUPABASE_CONFIGURED) return "already";
  const db = getSupabaseAdmin()!;
  const { data: pending, error: pe } = await db.from("batch_items").select("id").eq("batch_id", batchId).in("status", ["queued", "running"]).limit(1);
  if (pe) throw new Error(`notify read failed: ${pe.message}`);
  if ((pending ?? []).length) return "not_finished";
  const { data: claimed, error } = await db
    .from("batch_runs")
    .update({ notify_claimed_at: new Date().toISOString() })
    .eq("id", batchId)
    .is("notified_at", null)
    .or(`notify_claimed_at.is.null,notify_claimed_at.lt.${new Date(Date.now() - RECLAIM_AFTER_MS).toISOString()}`)
    .select("id, owner_email")
    .maybeSingle();
  if (error) throw new Error(`notify claim failed: ${error.message}`);
  if (!claimed) return "already";

  const { data: items, error: ie } = await db.from("batch_items").select("status, property_id, position").eq("batch_id", batchId).order("position");
  if (ie) throw new Error(`notify items failed: ${ie.message}`);
  const ids = (items ?? []).map((i) => i.property_id);
  const { data: props } = ids.length ? await db.from("properties").select("id, name").in("id", ids) : { data: [] };
  const names = new Map((props ?? []).map((p) => [String(p.id), String(p.name)]));
  const summary = summarize((items ?? []).map((i) => ({ status: i.status as BatchItemStatus, name: names.get(String(i.property_id)) ?? "Logement retiré" })));

  if (summary.total > 0) {
    const { subject, html } = batchFinishedEmail(summary);
    await deps.send({ to: String(claimed.owner_email), subject, html, idempotencyKey: `b2b-batch-finished/${batchId}` });
  }
  await db.from("batch_runs").update({ notified_at: new Date().toISOString() }).eq("id", batchId);
  return summary.total > 0 ? "sent" : "nothing_to_say";
}

/** Finished batches whose email is still due (failed send, crash): retried by the cron. */
export async function notifyDueBatches(deps: NotifyDeps, limit = 20): Promise<number> {
  if (!SUPABASE_CONFIGURED) return 0;
  const { data, error } = await getSupabaseAdmin()!
    .from("batch_runs")
    .select("id")
    .is("notified_at", null)
    .not("finished_at", "is", null)
    .gte("finished_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
    .order("finished_at")
    .limit(limit);
  if (error) throw new Error(`notify sweep failed: ${error.message}`);
  let sent = 0;
  for (const r of data ?? []) {
    try {
      if ((await notifyBatchFinished(String(r.id), deps)) === "sent") sent++;
    } catch (err) {
      console.error(`[b2b] batch email failed batch=${r.id}:`, err instanceof Error ? err.message : err);
    }
  }
  return sent;
}

/** Whether real emails can leave (RESEND_API_KEY set). Tests run with it empty. */
export const emailEnabled = () => EMAIL_CONFIGURED;
