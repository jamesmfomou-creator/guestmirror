# GuestMirror 3.0 production launch, 2026-12-12

## Status

- LIVE on https://guestmirror.fr since 2026-12-12 at about 14:30:05 Paris.
- Official launch time used for measurement: **14:31:00 Paris** (`V3_LAUNCHED_AT`).

| Deployment | Commit | Created | Content |
|---|---|---|---|
| `guestmirror-58sjx4mpw` | main `7859942` | 14:29:30 | GuestMirror 3.0 |
| `guestmirror-8ctw6spui` | main `a6b82cc` | ~14:33 | exact launch time recorded; current production |

- Rollback point: deployment `guestmirror-7vc7ymxm8` (main `258c4be`, git tag `pre-v3-rollback`).

## Shipped (branch landing-transform-v1, 37 commits, fast-forward of main)

- Landing transform_v1:
  - hero "Transforme ton annonce Airbnb pour attirer plus de voyageurs.", the validated subtitle and the CTA "Transformer mon annonce" (navbar too);
  - social proof "Déjà plus de 1 000 analyses réalisées", the real count rounded down (confirmed on prod);
  - "Gratuit pour commencer · Sans connexion Airbnb";
  - loft before/after (Pexels 30767888 through the real studio) with the automatic and manual slider, and the title/description demo;
  - deliverables section, 4 steps, FAQ and final CTA;
  - `landing_version` on every event.
- Transformation result page (`RESULT_EXPERIENCE=transformation_v1`, tx_layout_v3):
  - reveal and photo studio (`PHOTO_STUDIO=1`, non-generative, nothing stored);
  - the "Annonce optimisée / Annonce actuelle" switch (the "onglet"), "why" sheets and copy-ready content;
  - ZIP and HD download for paid reports;
  - server-side free/paid boundary (`/api/tx-preview`, `/api/photo-studio`);
  - transformation paywall "Récupérer mon annonce — 7,90 €", with the claim check and the photos-ready veil.
- Airbnb reports only. Booking.com / Abritel reports (Pro) keep the classic page, because the transformation page speaks of Airbnb rules.
- Tracking:
  - `product_version=guestmirror_v3` on every client event, and on payments through their checkout;
  - new period id `experiment_config=guestmirror_v3_2026_12`;
  - admin `/admin/analytics#paywall-plan` has a "GuestMirror 3.0 (depuis le lancement)" column: funnel, offers, checkouts, payments, revenue, revenue per visitor and per result viewer, Pro subscriptions, renewals apart, and transformation / tab / studio usage;
  - `internal` events (?gm_internal=1) and test addresses are excluded. MRR is in the Abonnés section (Stripe).
- Paywall plan experiment closed early at 14:31. Final results: docs/experiments/paywall-plan-2026-12-final.md.

## Unchanged

- Prices and Stripe products, checkout, webhook, credits, renewals, onboarding, the analysis engine and its prompt (only the disclaimer string, set server side), B2B / Pro code, and existing accounts, reports, photos, purchases, lifetime accesses and subscriptions.
- No Supabase migration and no RLS change. Storage: nothing new is written.

## Environment (production)

- Added: `RESULT_EXPERIENCE=transformation_v1`, `PHOTO_STUDIO=1`, `LANDING_EXPERIENCE=transform_v1`.
- Not set (staging only): `STAGING_SHOW_ACCESS_CODES`, `EMAIL_DELIVERY_DISABLED`, `HERO_PROOF_PREVIEW_COUNT`, `RESULT_EXPERIENCE_QA`.

## Checks before the deploy

- Tests: 686 passed (28 skipped).
- TypeScript: clean.
- Lint on changed files: clean. One error was already there before this release in `AnalysisAhaFlow.tsx`, a file this release does not touch.
- `next build`: OK.
- Read-only regression: `buildTransformation` on all **1 099** production reports (Aug–Dec 2026), locked and unlocked: 2 198 builds, 0 failures.
- Stripe live (read-only):
  - prices 7,90 € (one-time), 34,90 €/month (Pro) and 89 € (lifetime) are active and match `lib/plans.ts`;
  - the guestmirror.fr webhook is enabled (12 events);
  - 3 active subscriptions (legacy Plus 6,90 €), untouched.
- Staging measures of the landing: CLS 0, hero images 202 KB, LCP 1.2–3.2 s depending on staging server response.

## Smoke tests on production

Run in a browser marked internal, with a test address.
- Landing, mobile and desktop: hero, slider auto + manual + keyboard, no overflow, no console error.
- `/pricing`, `/espace`, `/pro`, `/privacy` and `/terms` return 200.
- 9 existing reports (4 paid, 2 paid before October, 3 locked) render the 3.0 page with the studio: HTTP 200, no error. Only the status was checked; no content was captured.
- Full journey, one real analysis (`smoke-v3-20261212@example.com`, report 38e5a230):
  1. landing to analyze;
  2. email and onboarding;
  3. result in 61 s;
  4. reveal and the tab;
  5. 15 studio/preview images, 0 broken;
  6. paywall;
  7. **Stripe Checkout live, 7,90 €, not paid.**
- Events in the DB carry product_version guestmirror_v3, internal=true, landing transform_v1 and tx_layout_v3, through to `checkout_started`.
- Login: a single-use code for the test address, verified through `/api/access/verify`. Mon espace lists the analysis and opens it.
- Vercel logs for the last hour: only 200/304, no error, no 5xx.

## Not verified

- No real payment, so the webhook, unlock and grant were not run in live after this deploy. That code is unchanged, and the full chain was tested end to end in Stripe TEST on staging on 11/12.
- Renewals and failed payments: code unchanged, not exercised.
- GuestMirror Pro: no Pro report exists in production. Only `/pro` and its gate were checked.
- WebKit / iOS Safari: not tested (Playwright WebKit unavailable on this machine).

## Rollback

1. Instant: `vercel rollback https://guestmirror-7vc7ymxm8-jamesmfomou-8358s-projects.vercel.app` (or promote it in the Vercel dashboard). The old code ignores the three new variables.
2. Or by switch (keeps the tracking): remove `RESULT_EXPERIENCE` and/or `LANDING_EXPERIENCE` in Vercel production, then redeploy. You get the classic result page or the classic landing.
3. Git: `git revert` of main back to the `pre-v3-rollback` tag, then push.
4. Reports and data need nothing: no migration, no data written by 3.0 except analytics events.

## Watch over the next 48 h

- Vercel errors and 5xx on `/api/photo-studio` and `/api/tx-preview`: CPU and memory of sharp, and cold starts of 2–3 s.
- The first real payment: in Stripe, then a `payment_completed` with product_version guestmirror_v3, then the unlocked report.
- Funnel steps result → paywall → checkout in the 3.0 column. Volume is low on a weekend.
- AI budget: unchanged per analysis.
- Messages from users about missing photos on old reports (the studio needs stored photos).

## Leftovers

- Production smoke analysis 38e5a230 under a test address: excluded from the stats; it can stay or be deleted.
- An unpaid live Checkout Session: it expires by itself.
- The test login code: single-use, expires 15 min after creation.
- Staging cleanup still to do (see memory transformation-v1): DEMO_MODE, STAGING_SHOW_ACCESS_CODES, HERO_PROOF_PREVIEW_COUNT, the TEST Stripe webhook, the test promo code, and the QA Pro grant.
