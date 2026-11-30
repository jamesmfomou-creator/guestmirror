import { SUPABASE_CONFIGURED } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { normalizeEmail } from "@/lib/access/accessStore";

// Feature flag of the whole B2B surface (dashboard, /api/pro/*, worker,
// "Mes logements" card), on top of the Conciergerie offer check.
//   B2B_MODE=off  (default, also when unset): nothing B2B is visible or runs.
//   B2B_MODE=beta: only emails listed in b2b_beta_access (migration 0019);
//                  adding a beta account is one SQL insert, no redeploy.
//   B2B_MODE=all : every Conciergerie account.
// Fails closed: an unreadable beta list means "not allowed".

export type B2BMode = "off" | "beta" | "all";

export function b2bMode(): B2BMode {
  const v = process.env.B2B_MODE?.trim().toLowerCase();
  return v === "all" || v === "beta" ? v : "off";
}

export async function b2bAllowed(rawEmail: string | null | undefined): Promise<boolean> {
  const mode = b2bMode();
  if (mode === "off") return false;
  if (mode === "all") return true;
  const email = normalizeEmail(rawEmail);
  if (!email || !SUPABASE_CONFIGURED) return false;
  const { data, error } = await getSupabaseAdmin()!.from("b2b_beta_access").select("email").eq("email", email).maybeSingle();
  if (error) {
    console.error("[b2b] beta list unreadable, access refused:", error.message);
    return false;
  }
  return data !== null;
}
