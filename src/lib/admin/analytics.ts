import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { dedupePaymentRows, isRenewalPayment } from "@/lib/admin/paymentRows";
import { SUPABASE_CONFIGURED } from "@/lib/env";
import { Goal } from "@/lib/types";
import {
  computeReliabilityStats,
  effectiveFailedRows,
  EMPTY_RELIABILITY_STATS,
  isRecoveryAffected,
  ReliabilityStats,
  stepTimingRows,
} from "./attemptStats";
import {
  computePaywallExperimentStats,
  emptyPaywallExperimentStats,
  type PaywallExperimentStats,
} from "./paywallExperimentStats";
import { computeOfferStats, emptyOfferStats, type OfferStats } from "./offerStats";
import { OFFERS, PRICING_VERSION } from "@/lib/plans";
import {
  computeLoaderExperimentStats,
  emptyLoaderExperimentStats,
  type LoaderExperimentStats,
} from "./loaderExperimentStats";

export type Period = "today" | "7d" | "30d";

// upload_started/upload_completed used to sit here, but upload_completed
// fired for URL-only submissions too (no screenshot involved), which is
// what produced impossible numbers like "completed" outnumbering
// "started". listing_input_submitted fires exactly once per method (see
// AnalyzeWizard.goToEmail) and replaces both as the funnel step -- the
// old events still fire unchanged elsewhere, just not used here anymore.
// Same labels as StepGoal.tsx's GOAL_OPTIONS, kept here independently
// (no shared import -- this file runs server-side, StepGoal.tsx is a
// client component) since the admin dashboard needs the label text, not
// the component.
export const GOAL_LABELS: Record<Goal, string> = {
  improve_appeal: "Améliorer mon annonce pour donner davantage envie de réserver",
  reduce_hesitation: "Identifier ce qui peut faire hésiter les voyageurs",
  // Journey goal_value_v1 (2026-11-19). The onboarding labels were reworded
  // that day; the stored values, and these dashboard labels, are unchanged.
  improve_photos: "Améliorer mes photos et ma présentation",
  verify_improvements: "Vérifier les améliorations apportées à mon annonce",
  optimize_multiple: "Optimiser plusieurs logements Airbnb",
};

export const FUNNEL_STEPS: { key: string; label: string }[] = [
  { key: "landing_view", label: "Landing views" },
  { key: "cta_test_clicked", label: "CTA clicks" },
  { key: "listing_input_submitted", label: "Annonce soumise" },
  { key: "email_submitted", label: "Emails soumis" },
  { key: "analysis_started", label: "Analyses démarrées" },
  { key: "analysis_completed", label: "Analyses complétées" },
  { key: "free_result_viewed", label: "Résultats vus" },
  { key: "paywall_viewed", label: "Paywalls vus" },
  { key: "unlock_clicked", label: "Unlock clicks" },
  { key: "checkout_started", label: "Checkouts démarrés" },
  { key: "payment_completed", label: "Paiements complétés" },
];

export interface EventRow {
  event_name: string;
  anonymous_id: string | null;
  session_id: string | null;
  source: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

interface AnalysisRow {
  id: string;
  email: string | null;
  overall_score: number;
  created_at: string;
  goal: string | null;
}

interface PaymentRow {
  amount: number | null;
  status: string;
  created_at: string;
}

export interface FunnelStepResult {
  key: string;
  label: string;
  count: number;
  rateFromPrevious: number | null;
}

export interface SourceRow {
  source: string;
  views: number;
  analyses: number;
  paywalls: number;
  payments: number;
  revenue: number;
}

export interface CampaignRow {
  campaign: string;
  views: number;
  analyses: number;
  paywalls: number;
  payments: number;
  revenue: number;
}

export interface UserRow {
  email: string;
  analysisCount: number;
  lastScore: number;
  firstSeen: string;
  lastSeen: string;
}

const PLUS_PRICE_EUR = 6.9;

export interface PricingFunnelStep {
  key: string;
  label: string;
  count: number;
}

export interface PricingStats {
  // period-scoped
  oneTimeOfferClicks: number;
  plusOfferClicks: number;
  oneTimePayments: number;
  oneTimeRevenue: number;
  newSubscriptions: number;
  newSubscriptionRevenue: number;
  cancellations: number;
  paymentFailures: number;
  revenueTotal: number;
  funnel: PricingFunnelStep[];
  // all-time snapshot (not period-scoped -- these describe current state)
  activePlusSubscriptions: number;
  mrr: number;
}

export interface AnalysisPerformanceStats {
  // Attempts are deduplicated by the client-generated attemptId carried on
  // analysis_started/analysis_progress_90/analysis_completed/analysis_failed
  // (shipped alongside this instrumentation -- older events predating it
  // have no attemptId and are counted individually rather than matched).
  attemptsStarted: number;
  attemptsCompleted: number;
  attemptsFailed: number;
  attemptsAbandoned: number;
  completionRate: number | null;
  avgDurationS: number | null;
  medianDurationS: number | null;
  p75DurationS: number | null;
  p90DurationS: number | null;
  avgTimeBefore90S: number | null;
  // "Finalizing" = gap between the client's cosmetic 90%-cap progress-bar
  // checkpoint (analysis_progress_90, a fixed client-side timer -- see
  // AnalyzeWizard -- NOT a real backend phase boundary) and the attempt's
  // actual resolution. avgFinalizingS blends successful AND failed
  // attempts, which skews it well above avgDurationS (successes only)
  // because failures are bimodal: some fail almost instantly, others run
  // close to the AI timeout -- see avgFinalizingSuccessS/FailedS for the
  // split that explains the gap instead of hiding it.
  avgFinalizingS: number | null;
  avgFinalizingSuccessS: number | null;
  avgFinalizingFailedS: number | null;
  // Of the abandoned attempts, how many never reached the "finalizing"
  // (~90%) phase vs. abandoned while already finalizing.
  abandonedBeforeFinalizing: number;
  abandonedDuringFinalizing: number;
}

export interface ErrorBreakdownRow {
  code: string;
  count: number;
}

// Generic sample stats (avg/median/p75/p90/N), unitless -- used both for
// step durations (seconds, via stepTimingStatsFor) and for raw counts like
// AI token usage (via tokenStatsFor) where dividing by 1000 wouldn't make
// sense.
export interface NumberStats {
  avg: number | null;
  median: number | null;
  p75: number | null;
  p90: number | null;
  sampleSize: number;
}

// Server-side step breakdown of a single analysis, read from the timings
// object /api/analyze returns and the client forwards onto its own
// analysis_completed event (see AnalyzeWizard.finishAndRedirect). Only
// analyses run after this instrumentation shipped carry these fields --
// older completed rows are simply excluded from each step's sample
// (sampleSize reflects that) rather than skewing the stats with zeros.
export interface StepTimingStats {
  avgS: number | null;
  medianS: number | null;
  p75S: number | null;
  p90S: number | null;
  sampleSize: number;
}

export interface StepTimings {
  urlExtraction: StepTimingStats;
  imagePreprocessing: StepTimingStats;
  aiCall: StepTimingStats;
  parsing: StepTimingStats;
  imageStorage: StepTimingStats;
  database: StepTimingStats;
  finalization: StepTimingStats;
  total: StepTimingStats;
  aiInputTokens: NumberStats;
  aiOutputTokens: NumberStats;
  aiRetryCount: NumberStats;
}

// Per-method (lien Airbnb / capture / capture+lien) breakdown. Every
// relevant event carries its own input_method field (see
// AnalyzeWizard.inputMethod() and its propagation into payment_completed
// via the Stripe webhook's trackServerEvent), so each metric below is a
// direct group-by on that field -- no cross-referencing between event
// types needed.
export interface MethodStats {
  submissions: number;
  started: number;
  completed: number;
  failed: number;
  payments: number;
}

export interface MethodBreakdown {
  airbnbUrl: MethodStats;
  screenshot: MethodStats;
  mixed: MethodStats;
}

// "Aha moment" pre-paywall A/B test (marketing experiment -- distinct from
// GuestMirror's own A/B photo compare product feature). Only events that
// carry an ab_variant are counted; older events without one are ignored
// rather than mis-bucketed.
export interface AbVariantStats {
  visitors: number;
  analysesCompleted: number;
  resultsViewed: number;
  ahaMomentsViewed: number;
  unlockCtaClicks: number;
  // Diagnostic only (see ANALYTICS_EVENTS's comment on paywall_mounted):
  // compares against unlockCtaClicks and paywallsViewed to tell apart "the
  // paywall never rendered" from "it rendered but was never scrolled into
  // view" for the gap between the two.
  paywallsMounted: number;
  paywallsViewed: number;
  unlockClicks: number;
  checkoutsStarted: number;
  paymentsCompleted: number;
  revenue: number;
  resultToPaywallRate: number | null;
  paywallToUnlockRate: number | null;
  unlockToCheckoutRate: number | null;
  checkoutToPaymentRate: number | null;
  resultToPaymentRate: number | null;
  revenuePerVisitor: number | null;
  revenuePerAnalysis: number | null;
  revenuePerPaywall: number | null;
}

export interface AbTestStats {
  A: AbVariantStats;
  B: AbVariantStats;
}

// Cross-tab for the "Profil des utilisateurs" admin block: how many
// biens/quel profil converts into which plan. Built entirely from
// analytics_events' own metadata (paywall_viewed / {plan}_offer_clicked /
// payment_completed already carry user_type + property_count_range, see
// StepProfile + Paywall.tsx + the webhook's trackServerEvent propagation)
// -- no join against the analyses table needed.
export interface ProfileSegmentStats {
  analysesCompleted: number;
  paywallsViewed: number;
  oneTimeChosen: number;
  plusChosen: number;
  lifetimeChosen: number;
  payments: number;
  revenue: number;
}

export type PropertyCountKey = "1" | "2-5" | "6-20" | "21+";
export type UserTypeKey = "host" | "concierge" | "cohost" | "other";

export interface UserProfileStats {
  byPropertyCount: Record<PropertyCountKey, ProfileSegmentStats>;
  byUserType: Record<UserTypeKey, ProfileSegmentStats>;
}

export interface AnalyticsDashboard {
  /** Subscription renewals in the period: in `revenue`, never in the funnel or an experiment arm. */
  renewals: { count: number; revenue: number };
  configured: boolean;
  period: Period;
  since: string;
  uniqueVisitors: number;
  funnel: FunnelStepResult[];
  globalConversionRate: number | null;
  revenue: number;
  bySource: SourceRow[];
  byCampaign: CampaignRow[];
  users: UserRow[];
  pricing: PricingStats;
  analysisPerformance: AnalysisPerformanceStats;
  reliability: ReliabilityStats;
  errorBreakdown: ErrorBreakdownRow[];
  stepTimings: StepTimings;
  methodBreakdown: MethodBreakdown;
  userProfile: UserProfileStats;
  abTest: AbTestStats;
  // Paywall presentation experiment (lib/paywallExperiment.ts), independent
  // of abTest above. See lib/admin/paywallExperimentStats.ts.
  paywallExperiment: PaywallExperimentStats;
  // Analysis loader experiment (lib/loaderExperiment.ts). See
  // lib/admin/loaderExperimentStats.ts.
  loaderExperiment: LoaderExperimentStats;
  // Pricing v2 per-offer figures (lib/admin/offerStats.ts), plus a live
  // snapshot of active rights read from access_grants.
  offers: OfferStats & { activeConciergerie: number; conciergerieMrr: number; activeLifetime: number; grantsReadable: boolean };
  repeatUsage: {
    uniqueAnalysisUsers: number;
    totalAnalyses: number;
    avgAnalysesPerUser: number;
    usersWith2Plus: number;
    usersWith3Plus: number;
  };
  // Onboarding "objectif" question (variant B only, see StepGoal.tsx) --
  // how many completed analyses in this period picked each goal, for
  // content/positioning decisions. Always all 4 goals, 0 included, sorted
  // by count desc. Analyses with no goal (variant A, or predating the
  // question) are simply not counted anywhere here.
  goalBreakdown: { goal: Goal; label: string; count: number }[];
}

const PAGE_SIZE = 1000;

/**
 * Supabase/PostgREST caps every response at a fixed max-rows setting
 * (1000 by default) regardless of any `.limit()` requested in code, and
 * truncates silently rather than erroring. analytics_events routinely
 * exceeds that within a 7d/30d window, so without pagination the
 * unordered/oldest-first truncation was silently dropping the most
 * recent rows -- including same-day unlock_clicked/checkout_started/
 * payment_completed events -- from every metric computed below.
 */
async function fetchAllRows<T>(
  query: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;
  for (;;) {
    const { data } = await query(from, from + PAGE_SIZE - 1);
    const page = (data as T[] | null) ?? [];
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all;
}

function periodSince(period: Period): Date {
  const now = new Date();
  if (period === "today") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  const days = period === "7d" ? 7 : 30;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function distinctVisitor(row: EventRow): string {
  return row.anonymous_id || row.session_id || "unknown";
}

function metadataString(meta: Record<string, unknown> | null, path: string[]): string | null {
  let cur: unknown = meta;
  for (const key of path) {
    if (!cur || typeof cur !== "object") return null;
    cur = (cur as Record<string, unknown>)[key];
  }
  return typeof cur === "string" && cur ? cur : null;
}

function metadataNumber(meta: Record<string, unknown> | null, key: string): number {
  const v = meta?.[key];
  return typeof v === "number" ? v : 0;
}

// A subscription's first payment (subscription_started) is functionally
// equivalent to a one-time payment_completed for "did this visitor
// convert" purposes (funnel, revenue KPI, by-source/campaign, per-method
// breakdown, user profile, A/B test) -- but the two events are
// structurally different (see api/stripe/webhook/route.ts:
// handleOneTimeCheckout fires payment_completed, handleSubscriptionCheckout
// fires subscription_started instead) and carry different metadata shapes
// (amount in cents vs. a flat price in EUR). Without this, a Plus
// subscription conversion silently disappears from every one of those
// views even though the money is real -- it only ever showed up in the
// Pricing section's own subscription-specific counters.
export function isPaymentEvent(eventName: string): boolean {
  return eventName === "payment_completed" || eventName === "subscription_started";
}
export function paymentEventRevenueEur(r: EventRow): number {
  return r.event_name === "subscription_started"
    ? metadataNumber(r.metadata, "price")
    : metadataNumber(r.metadata, "amount") / 100;
}

function percentile(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null;
  const idx = Math.min(sortedAsc.length - 1, Math.floor(p * sortedAsc.length));
  return sortedAsc[idx];
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function emptyMethodStats(): MethodStats {
  return { submissions: 0, started: 0, completed: 0, failed: 0, payments: 0 };
}

function emptyProfileSegmentStats(): ProfileSegmentStats {
  return { analysesCompleted: 0, paywallsViewed: 0, oneTimeChosen: 0, plusChosen: 0, lifetimeChosen: 0, payments: 0, revenue: 0 };
}

function emptyStepTimingStats(): StepTimingStats {
  return { avgS: null, medianS: null, p75S: null, p90S: null, sampleSize: 0 };
}

function emptyNumberStats(): NumberStats {
  return { avg: null, median: null, p75: null, p90: null, sampleSize: 0 };
}

function stepTimingStatsFor(rowsForEvent: EventRow[], field: string): StepTimingStats {
  const valuesS = rowsForEvent
    .map((r) => metadataNumber(r.metadata, field))
    .filter((ms) => ms > 0)
    .map((ms) => ms / 1000)
    .sort((a, b) => a - b);
  return {
    avgS: average(valuesS),
    medianS: percentile(valuesS, 0.5),
    p75S: percentile(valuesS, 0.75),
    p90S: percentile(valuesS, 0.9),
    sampleSize: valuesS.length,
  };
}

function numberStatsFor(rowsForEvent: EventRow[], field: string): NumberStats {
  const values = rowsForEvent
    .map((r) => metadataNumber(r.metadata, field))
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  return {
    avg: average(values),
    median: percentile(values, 0.5),
    p75: percentile(values, 0.75),
    p90: percentile(values, 0.9),
    sampleSize: values.length,
  };
}

function emptyAbVariantStats(): AbVariantStats {
  return {
    visitors: 0,
    analysesCompleted: 0,
    resultsViewed: 0,
    ahaMomentsViewed: 0,
    unlockCtaClicks: 0,
    paywallsMounted: 0,
    paywallsViewed: 0,
    unlockClicks: 0,
    checkoutsStarted: 0,
    paymentsCompleted: 0,
    revenue: 0,
    resultToPaywallRate: null,
    paywallToUnlockRate: null,
    unlockToCheckoutRate: null,
    checkoutToPaymentRate: null,
    resultToPaymentRate: null,
    revenuePerVisitor: null,
    revenuePerAnalysis: null,
    revenuePerPaywall: null,
  };
}

export async function getAnalyticsDashboard(period: Period): Promise<AnalyticsDashboard> {
  const empty: AnalyticsDashboard = {
    configured: false,
    period,
    since: periodSince(period).toISOString(),
    uniqueVisitors: 0,
    renewals: { count: 0, revenue: 0 },
    funnel: FUNNEL_STEPS.map((s) => ({ ...s, count: 0, rateFromPrevious: null })),
    globalConversionRate: null,
    revenue: 0,
    bySource: [],
    byCampaign: [],
    users: [],
    analysisPerformance: {
      attemptsStarted: 0,
      attemptsCompleted: 0,
      attemptsFailed: 0,
      attemptsAbandoned: 0,
      completionRate: null,
      avgDurationS: null,
      medianDurationS: null,
      p75DurationS: null,
      p90DurationS: null,
      avgTimeBefore90S: null,
      avgFinalizingS: null,
      avgFinalizingSuccessS: null,
      avgFinalizingFailedS: null,
      abandonedBeforeFinalizing: 0,
      abandonedDuringFinalizing: 0,
    },
    reliability: EMPTY_RELIABILITY_STATS,
    errorBreakdown: [],
    stepTimings: {
      urlExtraction: emptyStepTimingStats(),
      imagePreprocessing: emptyStepTimingStats(),
      aiCall: emptyStepTimingStats(),
      parsing: emptyStepTimingStats(),
      imageStorage: emptyStepTimingStats(),
      database: emptyStepTimingStats(),
      finalization: emptyStepTimingStats(),
      total: emptyStepTimingStats(),
      aiInputTokens: emptyNumberStats(),
      aiOutputTokens: emptyNumberStats(),
      aiRetryCount: emptyNumberStats(),
    },
    methodBreakdown: {
      airbnbUrl: emptyMethodStats(),
      screenshot: emptyMethodStats(),
      mixed: emptyMethodStats(),
    },
    userProfile: {
      byPropertyCount: {
        "1": emptyProfileSegmentStats(),
        "2-5": emptyProfileSegmentStats(),
        "6-20": emptyProfileSegmentStats(),
        "21+": emptyProfileSegmentStats(),
      },
      byUserType: {
        host: emptyProfileSegmentStats(),
        concierge: emptyProfileSegmentStats(),
        cohost: emptyProfileSegmentStats(),
        other: emptyProfileSegmentStats(),
      },
    },
    abTest: { A: emptyAbVariantStats(), B: emptyAbVariantStats() },
    paywallExperiment: emptyPaywallExperimentStats(),
    loaderExperiment: emptyLoaderExperimentStats(),
    offers: { ...emptyOfferStats(), activeConciergerie: 0, conciergerieMrr: 0, activeLifetime: 0, grantsReadable: false },
    pricing: {
      oneTimeOfferClicks: 0,
      plusOfferClicks: 0,
      oneTimePayments: 0,
      oneTimeRevenue: 0,
      newSubscriptions: 0,
      newSubscriptionRevenue: 0,
      cancellations: 0,
      paymentFailures: 0,
      revenueTotal: 0,
      funnel: [],
      activePlusSubscriptions: 0,
      mrr: 0,
    },
    repeatUsage: {
      uniqueAnalysisUsers: 0,
      totalAnalyses: 0,
      avgAnalysesPerUser: 0,
      usersWith2Plus: 0,
      usersWith3Plus: 0,
    },
    goalBreakdown: [],
  };

  if (!SUPABASE_CONFIGURED) return empty;
  const supabase = getSupabaseAdmin()!;
  const since = periodSince(period);

  // Snapshot of v2 rights. Tolerant: before supabase/migrations/0010 is
  // applied the table does not exist yet, and the dashboard must still load.
  const grantsSnapshot = supabase
    .from("access_grants")
    .select("kind, status, paid_period_end")
    .in("status", ["active", "trialing"])
    .then(({ data, error }) => (error ? null : (data ?? [])));

  const [events, analyses, activeSubs, grants] = await Promise.all([
    fetchAllRows<EventRow>((from, to) =>
      supabase
        .from("analytics_events")
        .select("event_name, anonymous_id, session_id, source, metadata, created_at")
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<AnalysisRow>((from, to) =>
      supabase.from("analyses").select("id, email, overall_score, created_at, goal").range(from, to)
    ),
    fetchAllRows<{ subscription_status: string }>((from, to) =>
      supabase
        .from("subscriptions")
        .select("subscription_status")
        .in("subscription_status", ["active", "trialing"])
        .range(from, to)
    ),
    grantsSnapshot,
  ]);

  // Server-written attempt state (analysis_server_*, see
  // lib/analysisAttempts.ts) lives in the same table but is not visitor
  // behaviour: it has no anonymous_id and its source is "server". It is
  // split off here, before anything is counted, so it can never appear as
  // a phantom visitor, a "server" traffic source or a funnel step -- every
  // aggregate below keeps exactly the meaning it had before those rows
  // existed.
  // Duplicated webhook rows (lib/admin/paymentRows.ts) count once everywhere.
  const fetchedRows = dedupePaymentRows(events as EventRow[]);
  const serverRows = fetchedRows.filter((r) => r.event_name.startsWith("analysis_server_"));
  const rows = fetchedRows.filter((r) => !r.event_name.startsWith("analysis_server_"));
  const allAnalyses = analyses as AnalysisRow[];

  // ---- Funnel: distinct visitors per step, in order ----
  const visitorsByStep = new Map<string, Set<string>>();
  for (const step of FUNNEL_STEPS) visitorsByStep.set(step.key, new Set());
  const allVisitors = new Set<string>();

  for (const row of rows) {
    // A subscription renewal is revenue, not a conversion of this period's
    // visitors: it has no visitor (it used to appear as one "unknown"
    // visitor) and stays out of the funnel. See paymentRows.ts.
    if (isRenewalPayment(row)) continue;
    const visitor = distinctVisitor(row);
    allVisitors.add(visitor);
    const set = visitorsByStep.get(row.event_name);
    if (set) set.add(visitor);
    // subscription_started has no funnel step of its own -- it's the
    // subscription equivalent of payment_completed (see isPaymentEvent).
    if (row.event_name === "subscription_started") {
      visitorsByStep.get("payment_completed")?.add(visitor);
    }
  }

  const funnel: FunnelStepResult[] = FUNNEL_STEPS.map((step, i) => {
    const count = visitorsByStep.get(step.key)?.size ?? 0;
    const prevCount = i > 0 ? (visitorsByStep.get(FUNNEL_STEPS[i - 1].key)?.size ?? 0) : null;
    const rateFromPrevious = prevCount && prevCount > 0 ? count / prevCount : i === 0 ? null : 0;
    return { key: step.key, label: step.label, count, rateFromPrevious };
  });

  const landingCount = funnel[0]?.count ?? 0;
  const paymentCount = funnel[funnel.length - 1]?.count ?? 0;
  const globalConversionRate = landingCount > 0 ? paymentCount / landingCount : null;

  // ---- Revenue (payment_completed + subscription_started, see isPaymentEvent) ----
  const paymentRows = rows.filter((r) => isPaymentEvent(r.event_name));
  const revenue = paymentRows.reduce((sum, r) => sum + paymentEventRevenueEur(r), 0);
  const renewalRows = paymentRows.filter(isRenewalPayment);
  const renewals = {
    count: renewalRows.length,
    revenue: renewalRows.reduce((sum, r) => sum + paymentEventRevenueEur(r), 0),
  };

  // ---- By source ----
  const sourceMap = new Map<string, SourceRow>();
  function sourceBucket(source: string | null): SourceRow {
    const key = source || "direct";
    if (!sourceMap.has(key)) {
      sourceMap.set(key, { source: key, views: 0, analyses: 0, paywalls: 0, payments: 0, revenue: 0 });
    }
    return sourceMap.get(key)!;
  }
  const seenBySource: Record<string, Set<string>> = {};
  for (const row of rows) {
    const key = row.source || "direct";
    seenBySource[key] ??= new Set();
    const bucket = sourceBucket(row.source);
    const visitor = distinctVisitor(row);
    if (row.event_name === "landing_view" && !seenBySource[key].has(`v:${visitor}`)) {
      seenBySource[key].add(`v:${visitor}`);
      bucket.views += 1;
    }
    if (row.event_name === "analysis_completed" && !seenBySource[key].has(`a:${visitor}`)) {
      seenBySource[key].add(`a:${visitor}`);
      bucket.analyses += 1;
    }
    if (row.event_name === "paywall_viewed" && !seenBySource[key].has(`p:${visitor}`)) {
      seenBySource[key].add(`p:${visitor}`);
      bucket.paywalls += 1;
    }
    if (isPaymentEvent(row.event_name)) {
      bucket.payments += 1;
      bucket.revenue += paymentEventRevenueEur(row);
    }
  }
  const bySource = Array.from(sourceMap.values()).sort((a, b) => b.revenue - a.revenue || b.views - a.views);

  // ---- By campaign (from last_touch.campaign) ----
  const campaignMap = new Map<string, CampaignRow>();
  const seenByCampaign: Record<string, Set<string>> = {};
  for (const row of rows) {
    const campaign = metadataString(row.metadata, ["last_touch", "campaign"]) || "sans campagne";
    seenByCampaign[campaign] ??= new Set();
    if (!campaignMap.has(campaign)) {
      campaignMap.set(campaign, { campaign, views: 0, analyses: 0, paywalls: 0, payments: 0, revenue: 0 });
    }
    const bucket = campaignMap.get(campaign)!;
    const visitor = distinctVisitor(row);
    if (row.event_name === "landing_view" && !seenByCampaign[campaign].has(`v:${visitor}`)) {
      seenByCampaign[campaign].add(`v:${visitor}`);
      bucket.views += 1;
    }
    if (row.event_name === "analysis_completed" && !seenByCampaign[campaign].has(`a:${visitor}`)) {
      seenByCampaign[campaign].add(`a:${visitor}`);
      bucket.analyses += 1;
    }
    if (row.event_name === "paywall_viewed" && !seenByCampaign[campaign].has(`p:${visitor}`)) {
      seenByCampaign[campaign].add(`p:${visitor}`);
      bucket.paywalls += 1;
    }
    if (isPaymentEvent(row.event_name)) {
      bucket.payments += 1;
      bucket.revenue += paymentEventRevenueEur(row);
    }
  }
  const byCampaign = Array.from(campaignMap.values())
    .filter((c) => c.views > 0 || c.payments > 0)
    .sort((a, b) => b.revenue - a.revenue || b.views - a.views);

  // ---- Pricing: one-time vs Plus, which offer actually converts ----
  const countEvent = (name: string) => new Set(rows.filter((r) => r.event_name === name).map(distinctVisitor)).size;
  const oneTimePaymentRows = rows.filter((r) => r.event_name === "one_time_payment_completed");
  const oneTimeRevenue = oneTimePaymentRows.reduce((sum, r) => sum + metadataNumber(r.metadata, "amount") / 100, 0);
  const newSubscriptions = countEvent("subscription_started");
  const newSubscriptionRevenue = rows
    .filter((r) => r.event_name === "subscription_started")
    .reduce((sum, r) => sum + (metadataNumber(r.metadata, "price") || PLUS_PRICE_EUR), 0);

  const pricingFunnel: PricingFunnelStep[] = [
    { key: "paywall_viewed", label: "Paywall vu", count: countEvent("paywall_viewed") },
    { key: "one_time_offer_clicked", label: "Analyse unique cliquée", count: countEvent("one_time_offer_clicked") },
    { key: "plus_offer_clicked", label: "Plus cliqué", count: countEvent("plus_offer_clicked") },
    { key: "one_time_payment_completed", label: "Paiement analyse unique", count: countEvent("one_time_payment_completed") },
    { key: "subscription_started", label: "Abonnement démarré", count: countEvent("subscription_started") },
  ];

  const pricing: PricingStats = {
    oneTimeOfferClicks: countEvent("one_time_offer_clicked"),
    plusOfferClicks: countEvent("plus_offer_clicked"),
    oneTimePayments: countEvent("one_time_payment_completed"),
    oneTimeRevenue,
    newSubscriptions,
    newSubscriptionRevenue,
    cancellations: countEvent("subscription_cancelled"),
    paymentFailures: countEvent("subscription_payment_failed"),
    revenueTotal: oneTimeRevenue + newSubscriptionRevenue,
    funnel: pricingFunnel,
    activePlusSubscriptions: activeSubs?.length ?? 0,
    mrr: (activeSubs?.length ?? 0) * PLUS_PRICE_EUR,
  };

  // ---- Analysis loading performance: how long it really takes, and where
  // people give up. Attempts are matched by the client-generated attemptId
  // carried on analysis_started / analysis_progress_90 / analysis_completed
  // / analysis_failed (see AnalyzeWizard.tsx) rather than by session, which
  // breaks down across retries and rescans within the same session. ----
  const startedRows = rows.filter((r) => r.event_name === "analysis_started");
  const completedRows = rows.filter((r) => r.event_name === "analysis_completed");
  // Completed wins over failed for the same attempt (see effectiveFailedRows).
  const failedRows = effectiveFailedRows(
    completedRows,
    rows.filter((r) => r.event_name === "analysis_failed")
  );
  const progress90Rows = rows.filter((r) => r.event_name === "analysis_progress_90");

  function distinctAttemptCount(rowsForEvent: EventRow[]): number {
    const seen = new Set<string>();
    let count = 0;
    for (const r of rowsForEvent) {
      const id = metadataString(r.metadata, ["attemptId"]);
      if (id) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      count++;
    }
    return count;
  }

  const startedAtByAttempt = new Map<string, number>();
  for (const r of startedRows) {
    const id = metadataString(r.metadata, ["attemptId"]);
    if (id && !startedAtByAttempt.has(id)) startedAtByAttempt.set(id, new Date(r.created_at).getTime());
  }
  const progress90AtByAttempt = new Map<string, number>();
  for (const r of progress90Rows) {
    const id = metadataString(r.metadata, ["attemptId"]);
    if (id) progress90AtByAttempt.set(id, new Date(r.created_at).getTime());
  }
  const resolvedAttemptIds = new Set<string>();
  for (const r of [...completedRows, ...failedRows]) {
    const id = metadataString(r.metadata, ["attemptId"]);
    if (id) resolvedAttemptIds.add(id);
  }

  const durationsS = completedRows
    .map((r) => metadataNumber(r.metadata, "duration_ms"))
    .filter((ms) => ms > 0)
    .map((ms) => ms / 1000)
    .sort((a, b) => a - b);

  const timeBefore90S: number[] = [];
  for (const [id, at] of progress90AtByAttempt.entries()) {
    const startMs = startedAtByAttempt.get(id);
    if (startMs != null) timeBefore90S.push((at - startMs) / 1000);
  }

  const finalizingDurationsS: number[] = [];
  const finalizingDurationsSuccessS: number[] = [];
  const finalizingDurationsFailedS: number[] = [];
  for (const r of [...completedRows, ...failedRows]) {
    // Outcomes reached through connection recovery say how long the browser
    // was cut off, not how long finalizing takes.
    if (isRecoveryAffected(r)) continue;
    const id = metadataString(r.metadata, ["attemptId"]);
    const p90At = id ? progress90AtByAttempt.get(id) : undefined;
    if (p90At != null) {
      const gapS = (new Date(r.created_at).getTime() - p90At) / 1000;
      finalizingDurationsS.push(gapS);
      (r.event_name === "analysis_completed" ? finalizingDurationsSuccessS : finalizingDurationsFailedS).push(
        gapS
      );
    }
  }

  // ---- Error breakdown: group failed attempts by error_code (see
  // categorizeAnthropicError in lib/ai.ts and the codes set in
  // api/analyze/route.ts / AnalyzeWizard.tsx). Deduplicated by attemptId
  // the same way attemptsFailed is, so a single failed attempt only counts
  // once even if analysis_failed somehow fired twice for it. ----
  const errorCodeCounts = new Map<string, number>();
  const seenFailedAttempts = new Set<string>();
  for (const r of failedRows) {
    const id = metadataString(r.metadata, ["attemptId"]);
    if (id) {
      if (seenFailedAttempts.has(id)) continue;
      seenFailedAttempts.add(id);
    }
    const code = metadataString(r.metadata, ["error_code"]) || "unknown";
    errorCodeCounts.set(code, (errorCodeCounts.get(code) ?? 0) + 1);
  }
  const errorBreakdown: ErrorBreakdownRow[] = Array.from(errorCodeCounts.entries())
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count);

  // An attempt is "abandoned" once it started, was never resolved
  // (completed or failed), and it's been at least 5 minutes since it
  // started -- comfortably above the observed p90 (~90s) so a genuinely
  // slow-but-still-running analysis isn't miscounted as a drop-off.
  const ABANDON_THRESHOLD_MS = 5 * 60 * 1000;
  const nowMs = Date.now();
  let abandonedBeforeFinalizing = 0;
  let abandonedDuringFinalizing = 0;
  for (const [id, startMs] of startedAtByAttempt.entries()) {
    if (resolvedAttemptIds.has(id)) continue;
    if (nowMs - startMs < ABANDON_THRESHOLD_MS) continue;
    if (progress90AtByAttempt.has(id)) abandonedDuringFinalizing++;
    else abandonedBeforeFinalizing++;
  }
  const attemptsAbandoned = abandonedBeforeFinalizing + abandonedDuringFinalizing;

  const attemptsStarted = distinctAttemptCount(startedRows);
  const attemptsCompleted = distinctAttemptCount(completedRows);
  const attemptsFailed = distinctAttemptCount(failedRows);

  const analysisPerformance: AnalysisPerformanceStats = {
    attemptsStarted,
    attemptsCompleted,
    attemptsFailed,
    attemptsAbandoned,
    completionRate: attemptsStarted > 0 ? attemptsCompleted / attemptsStarted : null,
    avgDurationS: average(durationsS),
    medianDurationS: percentile(durationsS, 0.5),
    p75DurationS: percentile(durationsS, 0.75),
    p90DurationS: percentile(durationsS, 0.9),
    avgTimeBefore90S: average(timeBefore90S),
    avgFinalizingS: average(finalizingDurationsS),
    avgFinalizingSuccessS: average(finalizingDurationsSuccessS),
    avgFinalizingFailedS: average(finalizingDurationsFailedS),
    abandonedBeforeFinalizing,
    abandonedDuringFinalizing,
  };

  // ---- Server-side step breakdown (see /api/analyze's `timings` return
  // value, forwarded into analysis_completed's metadata) -- where the
  // total analysis time is actually spent, independent of the client-side
  // 90%-cap progress bar used above. ----
  const reliability = computeReliabilityStats(rows, serverRows, nowMs);
  const timingRows = stepTimingRows(completedRows, serverRows);

  const stepTimings: StepTimings = {
    urlExtraction: stepTimingStatsFor(timingRows, "url_extraction_duration_ms"),
    imagePreprocessing: stepTimingStatsFor(timingRows, "image_preprocessing_duration_ms"),
    aiCall: stepTimingStatsFor(timingRows, "ai_call_duration_ms"),
    parsing: stepTimingStatsFor(timingRows, "parsing_duration_ms"),
    imageStorage: stepTimingStatsFor(timingRows, "image_storage_duration_ms"),
    database: stepTimingStatsFor(timingRows, "database_duration_ms"),
    finalization: stepTimingStatsFor(timingRows, "finalization_duration_ms"),
    total: stepTimingStatsFor(timingRows, "total_duration_ms"),
    aiInputTokens: numberStatsFor(timingRows, "ai_input_tokens"),
    aiOutputTokens: numberStatsFor(timingRows, "ai_output_tokens"),
    // sampleSize here is the actually useful number: how many completed
    // analyses needed the one allowed application-level retry (see
    // APP_MAX_RETRIES in lib/ai.ts) -- avg/median are trivially 1 since
    // retry_count can only be 0 or 1, but the count itself is the signal.
    aiRetryCount: numberStatsFor(timingRows, "ai_retry_count"),
  };

  // ---- Per-method breakdown (lien Airbnb / capture / capture+lien).
  // Every event below carries its own input_method field directly (see
  // AnalyzeWizard.inputMethod() and its propagation into payment_completed
  // via the webhook), so this is just a group-by per event type -- no
  // cross-referencing between event types, and no risk of a screenshot
  // submission ever counting toward the airbnb_url bucket or vice versa. ----
  const METHOD_KEYS = ["airbnb_url", "screenshot", "mixed"] as const;
  type MethodKey = (typeof METHOD_KEYS)[number];

  function methodOf(r: EventRow): MethodKey | null {
    const m = metadataString(r.metadata, ["input_method"]);
    return m === "airbnb_url" || m === "screenshot" || m === "mixed" ? (m as MethodKey) : null;
  }
  // attemptId when present (started/completed/failed all carry one),
  // falling back to visitor for events that don't (listing_input_submitted
  // fires before attemptId exists).
  function methodDedupeKey(r: EventRow): string {
    return metadataString(r.metadata, ["attemptId"]) || distinctVisitor(r);
  }

  function countRowsByMethod(rowsForEvent: EventRow[]): Record<MethodKey, number> {
    const result: Record<MethodKey, number> = { airbnb_url: 0, screenshot: 0, mixed: 0 };
    for (const key of METHOD_KEYS) {
      result[key] = new Set(
        rowsForEvent.filter((r) => methodOf(r) === key).map(methodDedupeKey)
      ).size;
    }
    return result;
  }

  const submissionRows = rows.filter((r) => r.event_name === "listing_input_submitted");
  const paymentCompletedRows = rows.filter((r) => isPaymentEvent(r.event_name));

  const submissionsByMethod = countRowsByMethod(submissionRows);
  const startedByMethod = countRowsByMethod(startedRows);
  const completedByMethod = countRowsByMethod(completedRows);
  const failedByMethod = countRowsByMethod(failedRows);
  const paymentsByMethod: Record<MethodKey, number> = { airbnb_url: 0, screenshot: 0, mixed: 0 };
  for (const key of METHOD_KEYS) {
    paymentsByMethod[key] = paymentCompletedRows.filter((r) => methodOf(r) === key).length;
  }

  function methodStatsFor(key: MethodKey): MethodStats {
    return {
      submissions: submissionsByMethod[key],
      started: startedByMethod[key],
      completed: completedByMethod[key],
      failed: failedByMethod[key],
      payments: paymentsByMethod[key],
    };
  }

  const methodBreakdown: MethodBreakdown = {
    airbnbUrl: methodStatsFor("airbnb_url"),
    screenshot: methodStatsFor("screenshot"),
    mixed: methodStatsFor("mixed"),
  };

  // ---- User profile cross-tab (nombre de biens / type d'utilisateur x
  // analyses / paywalls / plan choisi / paiements). Every event below
  // already carries user_type + property_count_range directly in its
  // metadata (see StepProfile, Paywall.tsx, and the webhook's
  // trackServerEvent propagation for payment_completed) -- same
  // attemptId-or-visitor dedupe as methodDedupeKey above for analyses/
  // paywalls; clicks and payments are counted as raw events since each is
  // already a single discrete action. ----
  const PROPERTY_COUNT_KEYS = ["1", "2-5", "6-20", "21+"] as const;
  const USER_TYPE_KEYS = ["host", "concierge", "cohost", "other"] as const;

  function propertyCountOf(r: EventRow): PropertyCountKey | null {
    const v = metadataString(r.metadata, ["property_count_range"]);
    return (PROPERTY_COUNT_KEYS as readonly string[]).includes(v ?? "") ? (v as PropertyCountKey) : null;
  }
  function userTypeOf(r: EventRow): UserTypeKey | null {
    const v = metadataString(r.metadata, ["user_type"]);
    return (USER_TYPE_KEYS as readonly string[]).includes(v ?? "") ? (v as UserTypeKey) : null;
  }

  const paywallRows = rows.filter((r) => r.event_name === "paywall_viewed");
  const oneTimeClickRows = rows.filter((r) => r.event_name === "one_time_offer_clicked");
  const plusClickRows = rows.filter((r) => r.event_name === "plus_offer_clicked");
  const lifetimeClickRows = rows.filter((r) => r.event_name === "lifetime_offer_clicked");

  function distinctCountBySegment<K extends string>(
    rowsForEvent: EventRow[],
    segmentOf: (r: EventRow) => K | null,
    keys: readonly K[],
    dedupeKeyFn: (r: EventRow) => string
  ): Record<K, number> {
    const result = {} as Record<K, number>;
    const seen = {} as Record<K, Set<string>>;
    for (const k of keys) {
      result[k] = 0;
      seen[k] = new Set();
    }
    for (const r of rowsForEvent) {
      const seg = segmentOf(r);
      if (!seg) continue;
      const dk = dedupeKeyFn(r);
      if (seen[seg].has(dk)) continue;
      seen[seg].add(dk);
      result[seg]++;
    }
    return result;
  }

  function rawCountBySegment<K extends string>(
    rowsForEvent: EventRow[],
    segmentOf: (r: EventRow) => K | null,
    keys: readonly K[]
  ): Record<K, number> {
    const result = {} as Record<K, number>;
    for (const k of keys) result[k] = 0;
    for (const r of rowsForEvent) {
      const seg = segmentOf(r);
      if (seg) result[seg]++;
    }
    return result;
  }

  function revenueBySegment<K extends string>(
    rowsForEvent: EventRow[],
    segmentOf: (r: EventRow) => K | null,
    keys: readonly K[]
  ): Record<K, number> {
    const result = {} as Record<K, number>;
    for (const k of keys) result[k] = 0;
    for (const r of rowsForEvent) {
      const seg = segmentOf(r);
      if (seg) result[seg] += paymentEventRevenueEur(r);
    }
    return result;
  }

  function buildUserProfileDimension<K extends string>(
    segmentOf: (r: EventRow) => K | null,
    keys: readonly K[]
  ): Record<K, ProfileSegmentStats> {
    const completed = distinctCountBySegment(completedRows, segmentOf, keys, methodDedupeKey);
    const paywalls = distinctCountBySegment(paywallRows, segmentOf, keys, distinctVisitor);
    const oneTime = rawCountBySegment(oneTimeClickRows, segmentOf, keys);
    const plus = rawCountBySegment(plusClickRows, segmentOf, keys);
    const lifetime = rawCountBySegment(lifetimeClickRows, segmentOf, keys);
    const payments = rawCountBySegment(paymentCompletedRows, segmentOf, keys);
    const revenue = revenueBySegment(paymentCompletedRows, segmentOf, keys);
    const result = {} as Record<K, ProfileSegmentStats>;
    for (const k of keys) {
      result[k] = {
        analysesCompleted: completed[k],
        paywallsViewed: paywalls[k],
        oneTimeChosen: oneTime[k],
        plusChosen: plus[k],
        lifetimeChosen: lifetime[k],
        payments: payments[k],
        revenue: revenue[k],
      };
    }
    return result;
  }

  const userProfile: UserProfileStats = {
    byPropertyCount: buildUserProfileDimension(propertyCountOf, PROPERTY_COUNT_KEYS),
    byUserType: buildUserProfileDimension(userTypeOf, USER_TYPE_KEYS),
  };

  // ---- "Aha moment" pre-paywall A/B test ----
  function computeAbVariantStats(variant: "A" | "B"): AbVariantStats {
    const variantRows = rows.filter((r) => r.metadata?.ab_variant === variant);
    const countDistinct = (eventName: string) =>
      new Set(variantRows.filter((r) => r.event_name === eventName).map(distinctVisitor)).size;

    const visitors = new Set(variantRows.map(distinctVisitor)).size;
    const analysesCompleted = countDistinct("analysis_completed");
    const resultsViewed = countDistinct("result_viewed");
    const ahaMomentsViewed = countDistinct("aha_viewed");
    const unlockCtaClicks = countDistinct("unlock_cta_clicked");
    const paywallsMounted = countDistinct("paywall_mounted");
    const paywallsViewed = countDistinct("paywall_viewed");
    const unlockClicks = countDistinct("unlock_clicked");
    const checkoutsStarted = countDistinct("checkout_started");
    const paymentRows = variantRows.filter((r) => isPaymentEvent(r.event_name));
    const paymentsCompleted = paymentRows.length;
    const revenue = paymentRows.reduce((sum, r) => sum + paymentEventRevenueEur(r), 0);

    return {
      visitors,
      analysesCompleted,
      resultsViewed,
      ahaMomentsViewed,
      unlockCtaClicks,
      paywallsMounted,
      paywallsViewed,
      unlockClicks,
      checkoutsStarted,
      paymentsCompleted,
      revenue,
      resultToPaywallRate: resultsViewed > 0 ? paywallsViewed / resultsViewed : null,
      paywallToUnlockRate: paywallsViewed > 0 ? unlockClicks / paywallsViewed : null,
      unlockToCheckoutRate: unlockClicks > 0 ? checkoutsStarted / unlockClicks : null,
      checkoutToPaymentRate: checkoutsStarted > 0 ? paymentsCompleted / checkoutsStarted : null,
      resultToPaymentRate: resultsViewed > 0 ? paymentsCompleted / resultsViewed : null,
      revenuePerVisitor: visitors > 0 ? revenue / visitors : null,
      revenuePerAnalysis: analysesCompleted > 0 ? revenue / analysesCompleted : null,
      revenuePerPaywall: paywallsViewed > 0 ? revenue / paywallsViewed : null,
    };
  }

  const abTest: AbTestStats = { A: computeAbVariantStats("A"), B: computeAbVariantStats("B") };

  // ---- Paywall presentation experiment (control vs v2) ----
  // Restarted with pricing v2: comparing conversion across a price change
  // would mix two different offers. Client events carry pricing_version;
  // webhook payment events carry the v2 offer they were bought with.
  const pricingV2Rows = rows.filter(
    (r) =>
      r.metadata?.pricing_version === PRICING_VERSION ||
      (typeof r.metadata?.offer === "string" && r.metadata.offer in OFFERS)
  );
  const paywallExperiment = computePaywallExperimentStats(pricingV2Rows, {
    isPayment: isPaymentEvent,
    revenueEur: paymentEventRevenueEur,
  });

  // ---- Pricing v2: per offer + live rights snapshot ----
  const snapshotAtMs = Date.now();
  const liveGrants = (grants ?? []).filter(
    (g) => g.kind === "lifetime" || (g.paid_period_end !== null && new Date(g.paid_period_end).getTime() > snapshotAtMs)
  );
  const activeConciergerie = liveGrants.filter((g) => g.kind === "conciergerie").length;
  const offers = {
    ...computeOfferStats(rows),
    activeConciergerie,
    conciergerieMrr: activeConciergerie * OFFERS.conciergerie.amountEur,
    activeLifetime: liveGrants.filter((g) => g.kind === "lifetime").length,
    grantsReadable: grants !== null,
  };

  // ---- Analysis loader experiment (control vs immersive) ----
  const loaderExperiment = computeLoaderExperimentStats(rows);

  // ---- Repeat usage + user list (all-time, from the analyses table itself) ----
  const perEmail = new Map<string, AnalysisRow[]>();
  for (const a of allAnalyses) {
    const key = a.email || `anon:${a.id}`;
    if (!perEmail.has(key)) perEmail.set(key, []);
    perEmail.get(key)!.push(a);
  }
  const counts = Array.from(perEmail.values()).map((v) => v.length);
  const uniqueAnalysisUsers = perEmail.size;
  const totalAnalyses = allAnalyses.length;

  const users: UserRow[] = Array.from(perEmail.entries())
    .filter(([email]) => !email.startsWith("anon:"))
    .map(([email, userAnalyses]) => {
      const sorted = [...userAnalyses].sort((a, b) => a.created_at.localeCompare(b.created_at));
      return {
        email,
        analysisCount: sorted.length,
        lastScore: sorted[sorted.length - 1].overall_score,
        firstSeen: sorted[0].created_at,
        lastSeen: sorted[sorted.length - 1].created_at,
      };
    })
    .sort((a, b) => b.analysisCount - a.analysisCount || b.lastSeen.localeCompare(a.lastSeen));

  return {
    configured: true,
    period,
    since: since.toISOString(),
    uniqueVisitors: allVisitors.size,
    renewals,
    funnel,
    globalConversionRate,
    revenue,
    bySource,
    byCampaign,
    users,
    pricing,
    analysisPerformance,
    reliability,
    errorBreakdown,
    stepTimings,
    methodBreakdown,
    userProfile,
    abTest,
    paywallExperiment,
    loaderExperiment,
    offers,
    repeatUsage: {
      uniqueAnalysisUsers,
      totalAnalyses,
      avgAnalysesPerUser: uniqueAnalysisUsers > 0 ? totalAnalyses / uniqueAnalysisUsers : 0,
      usersWith2Plus: counts.filter((c) => c >= 2).length,
      usersWith3Plus: counts.filter((c) => c >= 3).length,
    },
    goalBreakdown: computeGoalBreakdown(analyses, since),
  };
}

function computeGoalBreakdown(analyses: AnalysisRow[], since: Date): AnalyticsDashboard["goalBreakdown"] {
  const counts = new Map<Goal, number>();
  for (const row of analyses) {
    if (!row.goal || new Date(row.created_at) < since) continue;
    if (!(row.goal in GOAL_LABELS)) continue; // defensive: ignore any unexpected stored value
    const goal = row.goal as Goal;
    counts.set(goal, (counts.get(goal) ?? 0) + 1);
  }
  return (Object.keys(GOAL_LABELS) as Goal[])
    .map((goal) => ({ goal, label: GOAL_LABELS[goal], count: counts.get(goal) ?? 0 }))
    .sort((a, b) => b.count - a.count);
}
