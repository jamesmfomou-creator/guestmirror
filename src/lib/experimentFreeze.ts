import { V3_LAUNCHED_AT } from "@/lib/productVersion";

/**
 * Fixed experiment configuration (owner's decision, week of 23-29 Nov 2026).
 *
 * While `active`, every visitor -- new or returning -- gets ONE combination:
 *   Aha A/B (lib/ab.ts)               -> "B"
 *   Paywall (lib/paywallExperiment.ts) -> "control"
 *   Loader (lib/loaderExperiment.ts)   -> "immersive"
 *   Onboarding (lib/onboardingExperiment.ts) -> "background" (questions while
 *     the analysis already runs; owner's decision, 22 Nov 2026 evening)
 * It is the combination of the two sales of 17 and 19 Nov 2026 (two sales
 * prove nothing: this is a deliberate one-week bet, measured in
 * /admin/analytics "Configuration figée").
 *
 * How it applies: the variant readers (getAbVariant, getAbVariantServer,
 * getPaywallVariant(Server), getLoaderVariant, getOnboardingVariant) return
 * these values, and proxy.ts rewrites the experiment cookies to them, so the
 * page, the cookies and the analytics events always agree. The draw / resolve
 * functions and every variant's code are untouched.
 *
 * History (each period keeps its own `id` on the events):
 *   fixed_2026_11_23    23 Nov -> paywall plan activation: paywall "control".
 *   paywall_plan_2026_12  owner's 7-day experiment (100 % of B2C traffic, no
 *     randomised split): paywall "v2_plan" (lib/paywallExperiment.ts), every
 *     other value unchanged. `startsAt` MUST be set to the real activation
 *     time (Paris) in the deploy commit; the dashboard measures 7 full days
 *     from there. Nothing switches it off automatically after 7 days.
 *     Rollback of the paywall only: `paywall: "control"` + a new `id`.
 *
 *   guestmirror_v3_2026_12  GuestMirror 3.0 launch (lib/productVersion.ts V3_LAUNCHED_AT): the paywall plan
 *     experiment is CLOSED (PAYWALL_PLAN_EXPERIMENT below, stopped before its planned end). B2C Airbnb results now
 *     show the transformation page and its own paywall (components/transformation/TransformationPaywall); the
 *     fixed values below only apply where the classic page remains (incomplete reports, Pro reports on Booking.com
 *     or Abritel). Kept fixed so the funnel does not change under the launch.
 *
 * Rollback: set `active: false` -- the normal random draws resume (visitors
 * keep the cookie written during the freeze until it expires; change the
 * draws' shares if that matters).
 */
/**
 * The paywall plan experiment (7 days at 100 % of B2C traffic, paywall "v2_plan"), CLOSED at the GuestMirror 3.0
 * launch, before its planned end. Its events keep experiment_config = id; /admin/analytics reads it on
 * [startsAt, endedAt) only. A sequential observation on a small sample, never presented as conclusive.
 */
export const PAYWALL_PLAN_EXPERIMENT = {
  id: "paywall_plan_2026_12",
  /** Live on guestmirror.fr on 2026-12-07 at ~16:00:15 Paris (merge 81b087d); first full minute after it. */
  startsAt: "2026-12-07T16:01:00+01:00",
  plannedEndsAt: "2026-12-14T16:01:00+01:00",
  /** Closed by the GuestMirror 3.0 launch (owner's decision, 2026-12-12): = V3_LAUNCHED_AT. */
  endedAt: V3_LAUNCHED_AT,
  stoppedEarly: true,
} as const;

export const EXPERIMENT_FREEZE = {
  active: true,
  /** Tag added to every client analytics event while active. */
  id: "guestmirror_v3_2026_12",
  /** Start of the current period: the GuestMirror 3.0 launch (lib/productVersion.ts). */
  startsAt: V3_LAUNCHED_AT,
  ab: "B",
  paywall: "v2_plan",
  loader: "immersive",
  onboarding: "background",
} as const;

export function experimentFreezeActive(): boolean {
  return EXPERIMENT_FREEZE.active;
}
