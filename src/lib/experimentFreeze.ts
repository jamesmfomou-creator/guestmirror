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
 * Rollback: set `active: false` -- the normal random draws resume (visitors
 * keep the cookie written during the freeze until it expires; change the
 * draws' shares if that matters).
 */
export const EXPERIMENT_FREEZE = {
  active: true,
  /** Tag added to every client analytics event while active. */
  id: "paywall_plan_2026_12",
  /**
   * Start of the measured period: the paywall plan went live on guestmirror.fr
   * on 2026-12-07 at ~16:00:15 Paris (deployment of merge 81b087d, created
   * 15:59:48, build 25 s). First full minute after it; 7 days end on
   * 2026-12-14 16:01 Paris. Nothing switches the experiment off then.
   */
  startsAt: "2026-12-07T16:01:00+01:00",
  ab: "B",
  paywall: "v2_plan",
  loader: "immersive",
  onboarding: "background",
} as const;

export function experimentFreezeActive(): boolean {
  return EXPERIMENT_FREEZE.active;
}
