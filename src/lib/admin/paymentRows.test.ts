import { describe, expect, it } from "vitest";
import { dedupePaymentRows, isRenewalPayment, stripeRefOf } from "./paymentRows";

const row = (event_name: string, metadata: Record<string, unknown>, created_at = "2026-12-01T18:23:47Z") => ({ event_name, metadata, created_at });

describe("payment rows (production audit 2026-12-07)", () => {
  it("the twin renewal rows of 1 Dec 2026 count once; distinct payments stay", () => {
    const renewal = { plan: "plus", amount: 690, stripe_invoice_id: "in_1Uhum5", billing_reason: "subscription_cycle" };
    const rows = [
      row("payment_completed", renewal),
      row("payment_completed", renewal),
      row("subscription_renewed", renewal),
      row("subscription_renewed", renewal),
      row("payment_completed", { offer: "one_time", amount: 790, stripe_payment_intent_id: "pi_a" }),
      row("one_time_payment_completed", { offer: "one_time", amount: 790, stripe_payment_intent_id: "pi_a" }),
      row("payment_completed", { offer: "one_time", amount: 790, stripe_payment_intent_id: "pi_b" }),
      row("landing_view", {}),
      row("landing_view", {}),
    ];
    const out = dedupePaymentRows(rows);
    expect(out.filter((r) => r.event_name === "payment_completed")).toHaveLength(3);
    expect(out.filter((r) => r.event_name === "subscription_renewed")).toHaveLength(1);
    expect(out.filter((r) => r.event_name === "one_time_payment_completed")).toHaveLength(1);
    expect(out.filter((r) => r.event_name === "landing_view")).toHaveLength(2); // client events untouched
  });

  it("renewals are recognised; first purchases are not", () => {
    expect(isRenewalPayment(row("payment_completed", { billing_reason: "subscription_cycle" }))).toBe(true);
    expect(isRenewalPayment(row("payment_completed", { offer: "one_time" }))).toBe(false);
    expect(isRenewalPayment(row("payment_completed", { billing_reason: "subscription_create" }))).toBe(false);
    expect(isRenewalPayment(row("subscription_started", { stripe_subscription_id: "sub_1" }))).toBe(false);
  });

  it("stripe reference: invoice, then payment intent, then session", () => {
    expect(stripeRefOf(row("payment_completed", { stripe_invoice_id: "in_1", stripe_payment_intent_id: "pi_1" }))).toBe("in_1");
    expect(stripeRefOf(row("payment_completed", { stripe_session_id: "cs_1" }))).toBe("cs_1");
    expect(stripeRefOf(row("payment_completed", {}))).toBeNull();
  });
});
