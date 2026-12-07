// GuestMirror Pro (B2B v1 sold as a subscription): 34,90 €/mois, 20 analyses
// per paid month -- the existing Conciergerie Stripe price and grant (lib/plans.ts
// OFFERS.conciergerie), so renewals, quota reset, payment failures and
// cancellation keep the rules already tested.
//
// Sales switch (one place, fail closed):
//   NEXT_PUBLIC_PRO_SALES_OPEN=1  the Pro card shows "Choisir GuestMirror Pro"
//                                 and /api/pro/checkout creates subscriptions,
//                                 ONLY if B2B_MODE=all as well (never sell a
//                                 space that is not open to every subscriber).
//   anything else                 "Bientôt disponible", no payment possible.
// NEXT_PUBLIC_* is inlined at build time: changing it needs a redeploy.
//
// Tracking: every client event carries pro_sales ("open" | "closed"), and
// NEXT_PUBLIC_PRO_SALES_OPENED_AT (ISO, set when opening) marks the launch in
// the dashboard -- the B2C paywall experiment can then be read before/after.

export const PRO_LAUNCH_ID = "pro_v1";

export function proSalesOpen(env: Record<string, string | undefined> = process.env): boolean {
  return env.NEXT_PUBLIC_PRO_SALES_OPEN === "1";
}

/** When sales opened (ISO), or null. */
export function proSalesOpenedAt(env: Record<string, string | undefined> = process.env): string | null {
  const v = env.NEXT_PUBLIC_PRO_SALES_OPENED_AT?.trim();
  return v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
}
