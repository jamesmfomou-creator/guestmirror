import { creditsUsedInPeriod, listGrantsByEmail, normalizeEmail, packCreditsRemaining } from "@/lib/access/accessStore";
import { pickConciergerieGrant, resolveAccess } from "@/lib/access/entitlements";
import { proPlanFor, type ProPlan } from "./quota";
import { b2bAllowed } from "./access";

// Conciergerie rights of an owner email ALREADY verified by the caller
// (requirePro checks the session cookie on every /api/pro route). The engine
// reads them without cookies, so the same code can later run from a queue
// or a cron. Same building blocks and rules as getAccessForEmail
// (lib/access/reportAccess.ts), which is left unchanged; legacy B2C rights
// are irrelevant here (the dashboard is Conciergerie only).
export async function proPlanForOwner(ownerEmail: string): Promise<ProPlan | null> {
  const email = normalizeEmail(ownerEmail);
  if (!email || !(await b2bAllowed(email))) return null;
  const grants = await listGrantsByEmail(email);
  const chosen = pickConciergerieGrant(grants, Date.now());
  if (!chosen) return null;
  const [used, packCredits] = await Promise.all([creditsUsedInPeriod(chosen), packCreditsRemaining(email)]);
  const resolved = resolveAccess({
    grants,
    legacy: { plusActive: false, lifetimeActive: false },
    verified: true,
    scopeCheckoutSessionId: null,
    conciergerieUsed: used,
    packCredits,
    nowMs: Date.now(),
  });
  return proPlanFor({ ...resolved, email, portalCustomerId: null });
}
