import { describe, expect, it } from "vitest";
import { computeWeek, type WEvent } from "./weeklyComparison";

const meta = { key: "w", label: "w", from: "2026-12-07T00:00:00Z", to: "2026-12-14T00:00:00Z", started: true, now: Date.parse("2026-12-14T00:00:00Z") };
let n = 0;
const ev = (event_name: string, anon: string | null, m: Record<string, unknown> = {}, analysis: string | null = null): WEvent => ({
  event_name,
  anonymous_id: anon,
  analysis_id: analysis,
  metadata: m,
  created_at: `2026-12-08T10:00:${String(n++ % 60).padStart(2, "0")}Z`,
});

describe("weekly comparison (paywall plan)", () => {
  it("cohort rates never exceed 100 %, payments are deduplicated, renewals stay apart", () => {
    const events: WEvent[] = [
      ev("landing_view", "v1"), ev("landing_view", "v2"), ev("landing_view", "v3"),
      ev("free_result_viewed", "v1", {}, "a1"), ev("free_result_viewed", "v1", {}, "a1"), ev("free_result_viewed", "v2", {}, "a2"),
      ev("paywall_viewed", "v1"), ev("paywall_viewed", "v2"),
      ev("paywall_cta_clicked", "v1", { plan: "one_time" }),
      ev("checkout_started", "v1", { plan: "one_time" }, "a1"),
      // Paid in another browser (anonymous id of the analysis' first event = v9): still linked through the analysis.
      ev("payment_completed", "v9", { offer: "one_time", amount: 790, stripe_payment_intent_id: "pi_1" }, "a1"),
      ev("payment_completed", "v9", { offer: "one_time", amount: 790, stripe_payment_intent_id: "pi_1" }, "a1"),
      // A payment of someone who saw their result last week: in totals, not in the cohort.
      ev("payment_completed", "old", { offer: "lifetime", amount: 8900, stripe_payment_intent_id: "pi_2" }, "a_old"),
      ev("payment_completed", null, { plan: "plus", amount: 690, stripe_invoice_id: "in_1", billing_reason: "subscription_cycle" }),
      ev("payment_completed", null, { plan: "plus", amount: 690, stripe_invoice_id: "in_1", billing_reason: "subscription_cycle" }),
    ];
    const w = computeWeek(events, meta);
    expect(w.resultViewers).toBe(2);
    expect(w.payments).toBe(2);
    expect(w.paymentsByOffer).toEqual({ one_time: 1, lifetime: 1, conciergerie: 0 });
    expect(w.revenue).toBe(96.9);
    expect(w.renewals).toEqual({ count: 1, revenue: 6.9 });
    expect(w.paymentPerResultViewer).toEqual({ num: 1, den: 2, rate: 0.5 });
    expect(w.revenuePerResultViewer).toBe(48.45);
    expect(w.offerClickPerPaywallViewer.rate).toBe(0.5);
    expect(w.checkoutPerOfferClicker.rate).toBe(1);
    expect(w.paymentPerCheckout.rate).toBe(1);
    for (const r of [w.paymentPerResultViewer, w.paymentPerLandingVisitor, w.offerClickPerPaywallViewer, w.paymentPerPaywallViewer]) {
      expect(r.rate === null || r.rate <= 1).toBe(true);
    }
  });

  it("GuestMirror Pro subscriptions are counted apart, never in the B2C experiment figures", () => {
    const w = computeWeek(
      [
        ev("free_result_viewed", "v1", {}, "a1"),
        ev("subscription_started", "pro1", { plan: "conciergerie", offer: "conciergerie", price: 34.9, stripe_subscription_id: "sub_1" }),
        ev("payment_completed", "v1", { offer: "one_time", amount: 790, stripe_payment_intent_id: "pi_9" }, "a1"),
      ],
      meta
    );
    expect(w.paymentsByOffer.conciergerie).toBe(1);
    expect(w.revenueByOffer.conciergerie).toBe(34.9);
    expect(w.payments).toBe(1);
    expect(w.revenue).toBe(7.9);
    expect(w.revenuePerResultViewer).toBe(7.9);
  });

  it("an empty or not-started window gives zeros and null rates", () => {
    const w = computeWeek([], { ...meta, started: false });
    expect(w.hoursCovered).toBe(0);
    expect(w.paymentPerResultViewer.rate).toBeNull();
    expect(w.revenuePerResultViewer).toBeNull();
  });
});
