import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_CONFIGURED } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { clientIp, ipCounterKey } from "@/lib/analyzeRateLimit";
import { hashIdentifier } from "@/lib/serverSecret";
import { sendProAccessNotification } from "@/lib/email";
import {
  PROPERTY_COUNT_OPTIONS,
  ProAccessRateLimited,
  ProAccessUnavailable,
  proAccessSchema,
  saveProAccessRequest,
  type ProAccessStore,
} from "@/lib/proAccess";

// GuestMirror Pro private beta: stores an access request (supabase/migrations/
// 0021_pro_access_requests.sql). No payment, no account, no B2B right, no
// e-mail to the requester: the owner is notified (PRO_ACCESS_NOTIFY_EMAIL,
// lib/email.ts) and invites by hand.

const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const TABLE = "pro_access_requests";

function supabaseStore(db: SupabaseClient): ProAccessStore {
  return {
    async recentRequestsFromIp(ipHash, sinceIso) {
      const { count, error } = await db.from(TABLE).select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("updated_at", sinceIso);
      if (error) throw new ProAccessUnavailable(error.message);
      return count ?? 0;
    },
    async findByEmail(email) {
      const { data, error } = await db.from(TABLE).select("id, request_count").eq("email", email).maybeSingle();
      if (error) throw new ProAccessUnavailable(error.message);
      return (data as { id: string; request_count: number } | null) ?? null;
    },
    async insert(row) {
      const { error } = await db.from(TABLE).insert(row);
      if (!error) return "ok";
      if (error.code === "23505") return "duplicate";
      throw new ProAccessUnavailable(error.message);
    },
    async update(id, row) {
      const { error } = await db.from(TABLE).update(row).eq("id", id);
      if (error) throw new ProAccessUnavailable(error.message);
    },
  };
}

export async function POST(req: NextRequest) {
  const parsed = proAccessSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: "Vérifie ton e-mail, le nom de ta conciergerie et le nombre de logements.", code: "invalid" }, 400);
  }
  // Honeypot filled: answer like a success, store nothing.
  if (parsed.data.website) return json({ ok: true });
  if (!SUPABASE_CONFIGURED) return json({ error: "Les demandes d'accès sont indisponibles pour le moment.", code: "unavailable" }, 503);

  const ip = clientIp(req.headers);
  const ipHash = ip ? hashIdentifier("ip", ipCounterKey(ip)) : null;
  try {
    const store = supabaseStore(getSupabaseAdmin()! as unknown as SupabaseClient);
    const outcome = await saveProAccessRequest(parsed.data, ipHash, store);
    // Owner notification: best effort, never fails the stored request.
    try {
      const row = await store.findByEmail(parsed.data.email);
      await sendProAccessNotification({
        company: parsed.data.company,
        email: parsed.data.email,
        propertyCountLabel: PROPERTY_COUNT_OPTIONS.find((o) => o.value === parsed.data.propertyCount)?.label ?? parsed.data.propertyCount,
        requestedAt: new Date(),
        source: parsed.data.source,
        requestCount: row?.request_count ?? 1,
      });
    } catch (err) {
      console.error("[pro-access] owner notification failed:", err instanceof Error ? err.message : err);
    }
    return json({ ok: true, outcome });
  } catch (err) {
    if (err instanceof ProAccessRateLimited) {
      return json({ error: "Trop de demandes depuis cette connexion. Réessaie dans une heure.", code: "rate_limited" }, 429);
    }
    // Table missing (migration 0021 not applied) or database error: nothing stored, say so.
    console.error("[pro-access] request not stored:", err instanceof Error ? err.message : err);
    return json({ error: "Ta demande n'a pas pu être enregistrée. Réessaie dans quelques minutes.", code: "unavailable" }, 503);
  }
}
