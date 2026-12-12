// Product version carried by every analytics event (lib/analytics.ts enrichedProps, and payment events through the
// checkout's metadata in api/stripe/webhook). GuestMirror 3.0 = the transformation landing (lib/landingExperience.ts)
// and result page (lib/resultExperience.ts) with the photo studio.
//
// V3_LAUNCHED_AT: when GuestMirror 3.0 went live on guestmirror.fr (Paris time), set in the deployment commit from
// the production deployment's ready time. /admin/analytics measures GuestMirror 3.0 from there
// (lib/admin/weeklyComparison.ts), never mixed with the periods before.
export const PRODUCT_VERSION = "guestmirror_v3";

// Production deployment guestmirror-58sjx4mpw (main 7859942), created 14:29:30 Paris, Ready ~14:30:05; first full
// minute after it. This is also when the paywall plan experiment was closed (lib/experimentFreeze.ts).
export const V3_LAUNCHED_AT = "2026-12-12T14:31:00+01:00";

// Commercial statistics exclude the owner's tests: browsers marked with ?gm_internal=1 (event metadata
// internal: true) and test addresses (same patterns as the landing's analyses count, lib/store.ts).
const TEST_EMAIL_PATTERNS = [/@example\.(com|org)$/i, /e2e/i, /mailinator/i, /@test\./i, /^test@/i];

export function isTestOrInternalEvent(e: { metadata?: Record<string, unknown> | null; email?: string | null }): boolean {
  if (e.metadata?.internal === true) return true;
  const email = e.email ?? (typeof e.metadata?.email === "string" ? (e.metadata.email as string) : null);
  return Boolean(email && TEST_EMAIL_PATTERNS.some((p) => p.test(email)));
}
