// Server-written payment events (Stripe webhook) as the dashboard must read
// them. Two rules, found on production data (audit 2026-12-07):
//
//  1. Duplicates. Until the webhook fix of 2026-12-07, a subscription renewal
//     was recorded twice (invoice.paid and invoice.payment_succeeded arrive in
//     the same second and the read-then-insert dedupe cannot stop both). Rows
//     of the same event about the same Stripe object count once. Nothing is
//     deleted: the historical rows stay as they are.
//
//  2. Renewals are not conversions. A renewal (billing_reason
//     "subscription_cycle") is real money, but it has no visitor, no analysis
//     and no variant: it belongs to the subscriber's first purchase, months
//     ago. It counts in revenue, never as a payment of this period's funnel or
//     of an experiment arm.
//
// Stripe stays the source of truth: these events are written only by the
// signed webhook, on confirmed payments.

interface Row {
  event_name: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

const str = (m: Record<string, unknown> | null, k: string) => {
  const v = m?.[k];
  return typeof v === "string" && v ? v : null;
};

/** The Stripe object a server payment event is about, or null (client events, legacy rows). */
export function stripeRefOf(row: Row): string | null {
  const m = row.metadata;
  return (
    str(m, "stripe_invoice_id") ??
    str(m, "stripe_payment_intent_id") ??
    str(m, "stripe_session_id") ??
    (row.event_name === "subscription_started" ? str(m, "stripe_subscription_id") : null)
  );
}

/** Drops repeated rows of the same event about the same Stripe object; keeps the first. Order preserved. */
export function dedupePaymentRows<T extends Row>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const ref = stripeRefOf(r);
    if (!ref) return true;
    const key = `${r.event_name}|${ref}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** A subscription renewal (or any invoice other than the first one). */
export function isRenewalPayment(row: Row): boolean {
  if (row.event_name === "subscription_renewed") return true;
  if (row.event_name !== "payment_completed") return false;
  const reason = str(row.metadata, "billing_reason");
  return reason !== null && reason !== "subscription_create";
}
