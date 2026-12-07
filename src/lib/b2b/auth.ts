import { NextResponse } from "next/server";
import { currentIdentity } from "@/lib/access/session";
import { getAccessForEmail, type ReportAccess } from "@/lib/access/reportAccess";
import { SUPABASE_CONFIGURED } from "@/lib/env";
import { b2bAllowed } from "./access";
import { proPlanFor, type ProPlan } from "./quota";

export const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export type ProContext = { email: string; plan: ProPlan; access: ReportAccess };

/**
 * The verified professional behind this request: a full session (emailed
 * code, not a checkout-scoped one) whose email has the Conciergerie offer
 * (lib/b2b/quota.ts). Anything else gets a 401/403 and never learns whether
 * a given property or batch exists.
 */
export async function requirePro(): Promise<{ ok: true; ctx: ProContext } | { ok: false; response: NextResponse }> {
  if (!SUPABASE_CONFIGURED) return { ok: false, response: json({ error: "Espace professionnel indisponible." }, 503) };
  const identity = await currentIdentity();
  if (!identity || identity.scopeCheckoutSessionId !== null) {
    return { ok: false, response: json({ error: "Connecte-toi à ton espace.", code: "login_required" }, 401) };
  }
  const access = await getAccessForEmail(identity.email);
  // Feature flag first (B2B_MODE, lib/b2b/access.ts): outside the beta the
  // professional API answers as if the account had no professional plan.
  const plan = (await b2bAllowed(identity.email)) ? proPlanFor(access) : null;
  if (!plan) return { ok: false, response: json({ error: "L'espace logements est inclus dans l'offre Conciergerie.", code: "not_pro" }, 403) };
  return { ok: true, ctx: { email: identity.email, plan, access } };
}
