// "Paywall plan — 3 semaines" section of /admin/analytics: the week of
// 23-29 Nov 2026, the week of 30 Nov - 6 Dec 2026, and the 7 days of the
// paywall plan experiment (lib/experimentFreeze.ts, paywall "v2_plan").
//
// A sequential comparison with history, NOT a randomised A/B test: the three
// windows differ by more than the paywall (traffic, season, Black Friday
// until 30 Nov). The UI says so.
//
// Counting rules:
//  - steps are DISTINCT VISITORS (anonymous_id), never event volumes;
//  - payments are confirmed Stripe events (signed webhook), deduplicated
//    (lib/admin/paymentRows.ts); subscription renewals are reported apart and
//    never counted as a conversion;
//  - every rate is a share of ONE cohort (numerator included in the
//    denominator's visitors), so it can never exceed 100 %. Payments made in a
//    window by visitors who saw their result before it are in the totals, not
//    in the cohort rates;
//  - "paywall vu" changed meaning: before v2_plan, offers were shown only
//    after a click on "Débloquer mon plan d'amélioration" (paywall_viewed =
//    that click); with v2_plan the paywall is on the page at once
//    (paywall_viewed = scrolled into view). The primary metric is therefore
//    revenue per visitor who saw their result, with the purchase rate.

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/env";
import { EXPERIMENT_FREEZE, PAYWALL_PLAN_EXPERIMENT } from "@/lib/experimentFreeze";
import { V3_LAUNCHED_AT, isTestOrInternalEvent } from "@/lib/productVersion";
import { isPaymentEvent, paymentEventRevenueEur } from "@/lib/admin/analytics";
import { dedupePaymentRows, isRenewalPayment } from "@/lib/admin/paymentRows";

export interface WEvent {
  event_name: string;
  anonymous_id: string | null;
  analysis_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  email?: string | null;
}

export interface Ratio {
  num: number;
  den: number;
  rate: number | null;
}

export type OfferKey = "one_time" | "lifetime" | "conciergerie";

export interface WeekStats {
  key: string;
  label: string;
  from: string;
  to: string;
  /** false: the window has not started (experiment not active yet). */
  started: boolean;
  /** Hours covered so far (< 168: incomplete window). */
  hoursCovered: number;
  // Acquisition (distinct visitors; analyses: one per analysis id)
  landingVisitors: number;
  ctaClickers: number;
  listingSubmitters: number;
  emailSubmitters: number;
  analysesStarted: number;
  analysesCompleted: number;
  // Conversion
  resultViewers: number;
  paywallViewers: number;
  mainCtaClickers: number;
  lifetimeClickers: number;
  checkoutsByOffer: Record<OfferKey, number>;
  paymentsByOffer: Record<OfferKey, number>;
  revenueByOffer: Record<OfferKey, number>;
  /** B2C only (7,90 € + lifetime); GuestMirror Pro subscriptions are paymentsByOffer.conciergerie. */
  payments: number;
  revenue: number;
  renewals: { count: number; revenue: number };
  // Priority indicators (cohort shares)
  paymentPerResultViewer: Ratio;
  revenuePerResultViewer: number | null;
  paymentPerLandingVisitor: Ratio;
  revenuePerLandingVisitor: number | null;
  offerClickPerPaywallViewer: Ratio;
  checkoutPerOfferClicker: Ratio;
  paymentPerCheckout: Ratio;
  paymentPerPaywallViewer: Ratio;
  /** Share of client events tagged with the window's paywall_variant (data quality). */
  variants: Record<string, number>;
  // GuestMirror 3.0 usage (distinct visitors; 0 before its launch)
  transformationViewers: number;
  transformationRevealCompleters: number;
  sideTogglers: number;
  studioViewers: number;
  studioSliderUsers: number;
  contentCopiers: number;
}

const OFFERS: OfferKey[] = ["one_time", "lifetime", "conciergerie"];
const str = (e: WEvent, k: string) => {
  const v = e.metadata?.[k];
  return typeof v === "string" && v ? v : null;
};
const analysisOf = (e: WEvent) => e.analysis_id ?? str(e, "analysisId");

export function ratio(num: number, den: number): Ratio {
  // A cohort share: never above 100 % (num is built as a subset of den).
  const n = Math.min(num, den);
  return { num: n, den, rate: den > 0 ? n / den : null };
}

const zeroOffers = (): Record<OfferKey, number> => ({ one_time: 0, lifetime: 0, conciergerie: 0 });

/** Pure computation on events already limited to [from, to). */
export function computeWeek(events: WEvent[], meta: { key: string; label: string; from: string; to: string; started: boolean; now?: number }): WeekStats {
  // Commercial statistics: the owner's tests (?gm_internal=1) and test addresses are excluded (lib/productVersion.ts).
  const rows = dedupePaymentRows(events.filter((e) => !isTestOrInternalEvent(e)));
  const by = (name: string) => rows.filter((e) => e.event_name === name);
  const visitors = (list: WEvent[]) => new Set(list.map((e) => e.anonymous_id).filter((v): v is string => Boolean(v)));

  const landing = visitors(by("landing_view"));
  const resultViewerRows = by("free_result_viewed");
  const resultViewers = visitors(resultViewerRows);
  // Transformation result page (GuestMirror 3.0): it tracks its own paywall_viewed / paywall_cta_clicked (plan
  // one_time), so the conversion rows below read both pages the same way.
  const paywall = visitors(by("paywall_viewed"));
  const ctaRows = by("paywall_cta_clicked");
  const mainCta = visitors(ctaRows.filter((e) => str(e, "plan") === "one_time"));
  const lifetimeCta = visitors(ctaRows.filter((e) => str(e, "plan") === "lifetime"));
  const conciergerieCta = visitors(ctaRows.filter((e) => str(e, "plan") === "conciergerie"));
  const offerClickers = new Set([...mainCta, ...lifetimeCta, ...conciergerieCta]);

  const checkoutRows = by("checkout_started");
  const checkoutsByOffer = zeroOffers();
  for (const o of OFFERS) checkoutsByOffer[o] = visitors(checkoutRows.filter((e) => str(e, "plan") === o)).size;
  const checkoutVisitors = visitors(checkoutRows);
  const checkoutAnalyses = new Set(checkoutRows.map(analysisOf).filter((v): v is string => Boolean(v)));

  const paymentRows = rows.filter((e) => isPaymentEvent(e.event_name));
  const renewalRows = paymentRows.filter(isRenewalPayment);
  const newPayments = paymentRows.filter((e) => !isRenewalPayment(e));
  const paymentsByOffer = zeroOffers();
  const revenueByOffer = zeroOffers();
  const offerOf = (p: WEvent): OfferKey => {
    const o = (str(p, "offer") ?? str(p, "plan")) as OfferKey | null;
    return o && OFFERS.includes(o) ? o : p.event_name === "subscription_started" ? "conciergerie" : "one_time";
  };
  for (const p of newPayments) {
    const key = offerOf(p);
    paymentsByOffer[key] += 1;
    revenueByOffer[key] += paymentEventRevenueEur(p as never);
  }
  // B2C (7,90 € and lifetime) vs B2B (GuestMirror Pro = the Conciergerie price):
  // the paywall experiment is read on B2C sales only; Pro subscriptions are
  // reported apart (they start from /pro, not from the result page).
  const b2cPayments = newPayments.filter((p) => offerOf(p) !== "conciergerie");
  const revenue = b2cPayments.reduce((s, p) => s + paymentEventRevenueEur(p as never), 0);

  // Cohorts: who among the window's result viewers / paywall viewers / ...
  // paid. A payment is linked to a visitor through its analysis (the visitor
  // who viewed that analysis' result) or its own anonymous_id.
  const paidAnalyses = new Set(b2cPayments.map(analysisOf).filter((v): v is string => Boolean(v)));
  const paidAnon = visitors(b2cPayments);
  const viewersOfPaid = new Set(
    resultViewerRows.filter((e) => paidAnalyses.has(analysisOf(e) ?? "")).map((e) => e.anonymous_id).filter((v): v is string => Boolean(v))
  );
  const paid = (v: string) => paidAnon.has(v) || viewersOfPaid.has(v);
  const count = (set: Set<string>, pred: (v: string) => boolean) => [...set].filter(pred).length;
  const payingResultViewers = count(resultViewers, paid);

  const variants: Record<string, number> = {};
  for (const e of rows) {
    if (isPaymentEvent(e.event_name) || e.event_name === "subscription_renewed") continue;
    const v = str(e, "paywall_variant") ?? "(none)";
    variants[v] = (variants[v] ?? 0) + 1;
  }

  const now = meta.now ?? Date.now();
  const end = Math.min(Date.parse(meta.to), now);
  return {
    ...meta,
    hoursCovered: meta.started ? Math.max(0, Math.round((end - Date.parse(meta.from)) / 3600_000)) : 0,
    landingVisitors: landing.size,
    ctaClickers: visitors(by("cta_test_clicked")).size,
    listingSubmitters: visitors(by("listing_input_submitted")).size,
    emailSubmitters: visitors(by("email_submitted")).size,
    analysesStarted: visitors(by("analysis_started")).size,
    analysesCompleted: new Set(by("analysis_completed").map((e) => analysisOf(e) ?? e.created_at)).size,
    resultViewers: resultViewers.size,
    paywallViewers: paywall.size,
    mainCtaClickers: mainCta.size,
    lifetimeClickers: lifetimeCta.size,
    checkoutsByOffer,
    paymentsByOffer,
    revenueByOffer: Object.fromEntries(OFFERS.map((o) => [o, Math.round(revenueByOffer[o] * 100) / 100])) as Record<OfferKey, number>,
    payments: b2cPayments.length,
    revenue: Math.round(revenue * 100) / 100,
    renewals: { count: renewalRows.filter((e) => e.event_name === "payment_completed").length, revenue: Math.round(renewalRows.filter((e) => e.event_name === "payment_completed").reduce((s, p) => s + paymentEventRevenueEur(p as never), 0) * 100) / 100 },
    paymentPerResultViewer: ratio(payingResultViewers, resultViewers.size),
    revenuePerResultViewer: resultViewers.size > 0 ? Math.round((revenue / resultViewers.size) * 100) / 100 : null,
    paymentPerLandingVisitor: ratio(count(landing, paid), landing.size),
    revenuePerLandingVisitor: landing.size > 0 ? Math.round((revenue / landing.size) * 1000) / 1000 : null,
    offerClickPerPaywallViewer: ratio(count(paywall, (v) => offerClickers.has(v)), paywall.size),
    checkoutPerOfferClicker: ratio(count(offerClickers, (v) => checkoutVisitors.has(v)), offerClickers.size),
    paymentPerCheckout: ratio([...checkoutAnalyses].filter((a) => paidAnalyses.has(a)).length, checkoutAnalyses.size),
    paymentPerPaywallViewer: ratio(count(paywall, paid), paywall.size),
    variants,
    transformationViewers: visitors(by("transformation_viewed")).size,
    transformationRevealCompleters: visitors(by("transformation_reveal_completed")).size,
    sideTogglers: visitors(by("transformation_side_toggled")).size,
    studioViewers: visitors(by("photo_studio_viewed")).size,
    studioSliderUsers: visitors(by("photo_studio_slider_used")).size,
    contentCopiers: visitors(by("transformation_copy_clicked")).size,
  };
}

export const WEEK_EVENTS = [
  "landing_view",
  "cta_test_clicked",
  "listing_input_submitted",
  "email_submitted",
  "analysis_started",
  "analysis_completed",
  "free_result_viewed",
  "paywall_viewed",
  "paywall_cta_clicked",
  "checkout_started",
  "payment_completed",
  "subscription_started",
  "subscription_renewed",
  // GuestMirror 3.0
  "transformation_viewed",
  "transformation_reveal_completed",
  "transformation_side_toggled",
  "photo_studio_viewed",
  "photo_studio_slider_used",
  "transformation_copy_clicked",
];

const DAY = 24 * 3600 * 1000;

export function weekWindows(now: number = Date.now()) {
  // The paywall plan experiment, closed at the GuestMirror 3.0 launch (before its planned 7 days).
  const expStart = Date.parse(PAYWALL_PLAN_EXPERIMENT.startsAt);
  const expEnd = Date.parse(PAYWALL_PLAN_EXPERIMENT.endedAt);
  const v3Start = Date.parse(V3_LAUNCHED_AT);
  return [
    { key: "w_23_11", label: "23 → 29 nov.", from: "2026-11-22T23:00:00.000Z", to: "2026-11-29T23:00:00.000Z", started: true },
    { key: "w_30_11", label: "30 nov. → 6 déc.", from: "2026-11-29T23:00:00.000Z", to: "2026-12-06T23:00:00.000Z", started: true },
    {
      key: "experiment",
      label: "Paywall plan (arrêté le 12/12, avant échéance)",
      from: new Date(expStart).toISOString(),
      to: new Date(expEnd).toISOString(),
      started: now >= expStart,
    },
    {
      key: "v3",
      label: "GuestMirror 3.0 (depuis le lancement)",
      from: new Date(v3Start).toISOString(),
      // Open-ended: up to now (a 30-day horizon keeps the query bounded).
      to: new Date(v3Start + 30 * DAY).toISOString(),
      started: now >= v3Start,
    },
  ];
}

export interface WeeklyComparison {
  configured: boolean;
  experimentOn: boolean;
  configId: string;
  weeks: WeekStats[];
}

export async function getWeeklyComparison(now: number = Date.now()): Promise<WeeklyComparison> {
  const windows = weekWindows(now);
  const base = {
    experimentOn: false,
    configId: EXPERIMENT_FREEZE.id,
  };
  if (!SUPABASE_CONFIGURED) return { configured: false, ...base, weeks: windows.map((w) => computeWeek([], { ...w, now })) };
  const supabase = getSupabaseAdmin()!;
  const from = windows[0].from;
  const to = new Date(Math.min(now, Math.max(...windows.map((w) => Date.parse(w.to))))).toISOString();
  const rows: WEvent[] = [];
  for (let offset = 0; offset < 200_000; offset += 1000) {
    const { data, error } = await supabase
      .from("analytics_events")
      .select("event_name, anonymous_id, analysis_id, metadata, created_at, email")
      .in("event_name", WEEK_EVENTS)
      .gte("created_at", from)
      .lt("created_at", to)
      .order("created_at", { ascending: true })
      .range(offset, offset + 999);
    if (error || !data) break;
    rows.push(...(data as WEvent[]));
    if (data.length < 1000) break;
  }
  const inWindow = (a: string, b: string) => {
    const lo = Date.parse(a), hi = Date.parse(b);
    return rows.filter((r) => {
      const t = Date.parse(r.created_at);
      return t >= lo && t < hi;
    });
  };
  return {
    configured: true,
    ...base,
    weeks: windows.map((w) => computeWeek(w.started ? inWindow(w.from, w.to) : [], { ...w, now })),
  };
}
